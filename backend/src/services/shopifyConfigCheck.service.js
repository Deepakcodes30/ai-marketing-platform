// Is shopify/shopify.app.toml ready to deploy for THIS server? Compares the file with what the server itself will use, so a wrong address or a left-over placeholder is found before
// Shopify (or a customer) finds it. Pure: give it the file's text and the settings; it returns findings and changes nothing.
const REQUIRED_TOPICS = ['customers/data_request', 'customers/redact', 'shop/redact'];

// Just enough TOML for this file: `key = "value"`, `key = ["a", "b"]`, [tables] and [[arrays of tables]] (dotted names nest: [[webhooks.subscriptions]] lands in webhooks.subscriptions).
const parseToml = (text) => {
  const out = {}; let cur = out;
  const dig = (name) => name.split('.').reduce((o, k) => (o[k] = o[k] || {}), out);
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.replace(/\s+#.*$/, '').trim();
    if (!line || line.startsWith('#')) continue;
    let m;
    if ((m = /^\[\[([^\]]+)\]\]$/.exec(line))) {
      const parts = m[1].split('.'); const last = parts.pop(); const parent = parts.length ? dig(parts.join('.')) : out;
      cur = {}; (parent[last] = Array.isArray(parent[last]) ? parent[last] : []).push(cur); continue;
    }
    if ((m = /^\[([^\]]+)\]$/.exec(line))) { cur = dig(m[1]); continue; }
    if ((m = /^([A-Za-z0-9_]+)\s*=\s*(.+)$/.exec(line))) {
      const v = m[2].trim();
      if (v.startsWith('[')) cur[m[1]] = [...v.matchAll(/"([^"]*)"/g)].map((x) => x[1]);
      else if (v.startsWith('"')) cur[m[1]] = v.slice(1, -1);
      else cur[m[1]] = v === 'true' ? true : v === 'false' ? false : v;
    }
  }
  return out;
};

const stripSlash = (u) => String(u || '').replace(/\/+$/, '');

// settings: { appUrl, clientUrl, clientId (SHOPIFY_CLIENT_ID on the server, may be empty), production }
const check = (tomlText, settings) => {
  const t = parseToml(tomlText); const f = [];
  const add = (level, id, message) => f.push({ level, id, message });
  const appUrl = stripSlash(settings.appUrl); const clientUrl = stripSlash(settings.clientUrl);
  const wantRedirect = `${appUrl}/api/v1/stores/callback/shopify`; const wantWebhook = `${appUrl}/api/v1/stores/webhooks/shopify`;

  if (!t.client_id || /REPLACE|YOUR_|<|>|^$/i.test(t.client_id)) add('fail', 'client-id', 'client_id is still a placeholder: put the app\'s Client ID from the Shopify Dev Dashboard in shopify.app.toml.');
  else if (settings.clientId && settings.clientId !== t.client_id) add('fail', 'client-id-match', 'client_id in shopify.app.toml is not the same as SHOPIFY_CLIENT_ID on the server: Shopify would send customers to one app and the server would sign in as another.');
  else if (!settings.clientId) add('warn', 'client-id-server', 'SHOPIFY_CLIENT_ID is not set on the server, so it cannot be compared with the one in shopify.app.toml (and Connect Shopify stays hidden).');
  else add('ok', 'client-id', 'client_id matches SHOPIFY_CLIENT_ID.');

  if (stripSlash(t.application_url) !== clientUrl) add('fail', 'application-url', `application_url (${t.application_url || 'missing'}) is not the address the app is served from (CLIENT_URL: ${clientUrl}).`);
  else add('ok', 'application-url', 'application_url matches CLIENT_URL.');
  if (!/^https:\/\//.test(t.application_url || '')) add(settings.production ? 'fail' : 'warn', 'application-url-https', 'application_url is not https.');

  const redirects = (t.auth && t.auth.redirect_urls) || [];
  if (!redirects.map(stripSlash).includes(wantRedirect)) add('fail', 'redirect-url', `auth.redirect_urls must include exactly ${wantRedirect} (the server's APP_URL plus the callback path). It has: ${redirects.join(', ') || 'nothing'}.`);
  else add('ok', 'redirect-url', 'The OAuth redirect address matches APP_URL.');

  const subs = (t.webhooks && t.webhooks.subscriptions) || [];
  const compliance = [].concat(subs).filter((s) => s && Array.isArray(s.compliance_topics));
  const topics = new Set(compliance.flatMap((s) => s.compliance_topics));
  const missing = REQUIRED_TOPICS.filter((x) => !topics.has(x));
  if (missing.length) add('fail', 'compliance-topics', `The privacy topics ${missing.join(', ')} are not declared. Shopify will not list the app without all three.`);
  else add('ok', 'compliance-topics', 'All three privacy topics are declared.');
  const wrongUri = compliance.filter((s) => stripSlash(s.uri) !== wantWebhook);
  if (compliance.length && wrongUri.length) add('fail', 'webhook-uri', `The privacy webhook address must be exactly ${wantWebhook}. It has: ${wrongUri.map((s) => s.uri).join(', ')}.`);
  else if (compliance.length) add('ok', 'webhook-uri', 'The privacy webhook address matches APP_URL.');

  const scopes = String((t.access_scopes && t.access_scopes.scopes) || '').split(',').map((x) => x.trim()).filter(Boolean);
  if (!scopes.includes('read_orders')) add('fail', 'scopes', 'access_scopes must include read_orders (the app reads orders to report purchases).');
  else if (scopes.length > 1) add('warn', 'scopes-extra', `The app asks for more than it uses (${scopes.join(', ')}); Shopify reviewers look for the minimum.`);
  if (!(t.webhooks && t.webhooks.api_version)) add('warn', 'api-version', 'webhooks.api_version is not set.');
  if (settings.production && /localhost|127\.0\.0\.1/.test(`${appUrl} ${clientUrl}`)) add('fail', 'local-urls', 'APP_URL or CLIENT_URL points at this computer, not at the deployed services.');
  return f;
};

module.exports = { check, parseToml, REQUIRED_TOPICS };
