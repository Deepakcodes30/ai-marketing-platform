// A live check against a REAL Meta sandbox ad account or a REAL Google Ads test account: does the platform's own campaign-creation code produce requests that Meta and Google
// actually accept? The automated tests use fakes, so only this shows that. It is run by hand, by the owner of the test account, never by the test suite.
//
// Why it cannot spend money:
//   - Meta delivers nothing from a sandbox ad account, and Google test accounts "do not serve ads" (both platforms' own documentation). On top of that, every campaign this creates is
//     PAUSED, and a guard on the real HTTP client refuses any request that asks Meta for ACTIVE or Google to ENABLE a campaign.
//   - It does nothing unless: LIVE_SANDBOX_CONFIRM is set, the account is on an explicit allow-list, and for Google Google itself reports the account as a test account.
//   - Without --go it only READS (account details, and what it would create). With --go it creates one tiny paused campaign through the platform's own approval code, reads it back,
//     asserts it is paused, and always removes it again (and the draft rows it made), even when a step fails.
const axios = require('axios');

const VERSION = 'v6 (Meta error details + budget up to 5000)';
const CONFIRM = 'I_AM_USING_A_TEST_ACCOUNT';
const digits = (v) => String(v == null ? '' : v).replace(/\D/g, '');
const list = (v) => String(v || '').split(',').map((x) => x.trim()).filter(Boolean);

// -> a list of reasons the check must not run (empty = allowed). Pure, so it is tested.
const gates = ({ platform, accountKey, env }) => {
  const problems = [];
  if (env.LIVE_SANDBOX_CONFIRM !== CONFIRM) problems.push(`Set LIVE_SANDBOX_CONFIRM=${CONFIRM} to confirm this is a test account.`);
  const name = platform === 'meta' ? 'LIVE_SANDBOX_META_ACCOUNT_IDS' : 'LIVE_SANDBOX_GOOGLE_CUSTOMER_IDS';
  const allowed = list(env[name]).map(digits);
  if (!allowed.length) problems.push(`Set ${name} to the id of the test account (comma-separated for several).`);
  else if (!allowed.includes(digits(accountKey))) problems.push(`This ad account (${accountKey}) is not in ${name}, so it is not treated as a test account.`);
  if (env.NODE_ENV === 'production' && env.LIVE_SANDBOX_ALLOW_PRODUCTION !== 'yes') problems.push('NODE_ENV is production, and this check writes (and removes) draft rows. Use a staging copy, or set LIVE_SANDBOX_ALLOW_PRODUCTION=yes.');
  return problems;
};

// -> an error message if this outgoing request could start spending, else null. Pure, so it is tested.
const spendProblem = ({ url = '', method = 'get', params = {}, data = null }) => {
  const u = String(url);
  if (/graph\.facebook\.com/.test(u) && String(method).toLowerCase() === 'post') {
    let body = data;
    if (body && typeof body.get === 'function' && typeof body.append === 'function') body = Object.fromEntries(body.entries());
    if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = Object.fromEntries(new URLSearchParams(body).entries()); } }
    const status = String((params && params.status) || (body && body.status) || '').toUpperCase();
    if (status === 'ACTIVE') return `Refused: a request to Meta asked for status ACTIVE (${u}).`;
  }
  if (/googleads\.googleapis\.com/.test(u) && /(campaigns|googleAds):mutate$/.test(u)) {
    let body = data;
    if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = null; } }
    const ops = [...(body?.operations || []), ...(body?.mutateOperations || []).map((o) => o.campaignOperation).filter(Boolean)];
    for (const o of ops) {
      if (o.create && String(o.create.status || '').toUpperCase() !== 'PAUSED' && (/campaigns:mutate/.test(u) || o.create.advertisingChannelType)) return 'Refused: a Google campaign was not created PAUSED.';
      if (o.update && String(o.update.status || '').toUpperCase() === 'ENABLED') return 'Refused: a request asked Google to ENABLE a campaign.';
    }
  }
  return null;
};
let guardId = null;
const installGuard = () => {
  if (guardId !== null) return;
  guardId = axios.interceptors.request.use((config) => {
    const problem = spendProblem({ url: config.url, method: config.method, params: config.params, data: config.data });
    if (problem) throw new Error(`SPEND GUARD: ${problem}`);
    return config;
  });
};

// Meta's sandbox accounts answer GET act_N/promote_pages with an empty list, so the platform's own "this Page may advertise from this ad account" check (which is right for real accounts)
// always refuses them. With --assume-page-eligible, and ONLY for the allow-listed sandbox account, that one read-only request is answered locally with the Page being tested.
// Production code is untouched; everything else (creating the campaign, ad set, creative and ad) still goes to Meta for real. Returns a function that removes the stand-in.
const installPageStandIn = ({ metaAdAccountId, pagePlatformId }) => {
  const id = axios.interceptors.request.use((config) => {
    const m = /\/(act_\d+)\/promote_pages\b/.exec(String(config.url || ''));
    if (m && String(config.method || 'get').toLowerCase() === 'get' && digits(m[1]) === digits(metaAdAccountId)) {
      config.adapter = async (cfg) => ({ data: { data: [{ id: String(pagePlatformId) }] }, status: 200, statusText: 'OK', headers: {}, config: cfg });
    }
    return config;
  });
  return () => axios.interceptors.request.eject(id);
};

// What Meta itself said about a refused request, in one line (its own title and user message are the useful part; the platform's wrapper only says "Invalid parameter").
const metaErrorDetail = (url, body) => {
  const e = body?.error;
  if (!e) return '';
  let path = String(url || '');
  try { path = new URL(path).pathname; } catch { /* keep as is */ }
  const bits = [`code ${e.code ?? '?'}${e.error_subcode ? `/${e.error_subcode}` : ''}`];
  if (e.error_user_title) bits.push(`"${e.error_user_title}"`);
  if (e.error_user_msg) bits.push(e.error_user_msg);
  else if (e.message) bits.push(e.message);
  if (e.fbtrace_id) bits.push(`trace ${e.fbtrace_id}`);
  return `Meta said (${path}): ${bits.join(' - ')}`;
};

const makeReport = () => {
  const steps = [];
  const add = (step, ok, detail = '') => { steps.push({ step, ok, detail: String(detail) }); return ok; };
  return { steps, add, ok: () => steps.every((s) => s.ok) };
};
const msg = (err) => err?.response?.data?.error?.message || err?.response?.data?.error?.error_user_msg || err?.message || String(err);

// ---------------------------------------------------------------------------------------------------------------------------------------------------------------------
const runMeta = async ({ orgId, userId, adAccountId, pageId, imageUrl, budget, go = false, assumePageEligible = false, env = process.env, models = require('../../src/models'), services = null, now = () => Date.now() }) => {
  const report = makeReport();
  const { MetaAdAccount, CampaignDraft, CampaignDraftAdSet, CampaignDraftAd, Creative, CreativeAssetProfile } = models;
  const { decrypt } = require('../../src/utils/tokenEncryption.util');
  const builder = services?.builder || require('../../src/services/campaignBuilder.service');
  const profiles = services?.profiles || require('../../src/services/creativeAssetProfile.service');
  const config = require('../../src/config/env');
  const base = `https://graph.facebook.com/${config.meta.marketingApiVersion}`;

  const account = await MetaAdAccount.unscoped().findOne({ where: { id: adAccountId, organizationId: orgId } });
  if (!account) { report.add('Find the ad account', false, `Ad account #${adAccountId} is not in workspace #${orgId}.`); return report; }
  const problems = gates({ platform: 'meta', accountKey: account.metaAdAccountId, env });
  if (problems.length) { report.add('Safety checks', false, problems.join(' ')); return report; }
  report.add('Safety checks', true, `Confirmed test account ${account.metaAdAccountId}; allow-listed.`);
  const token = decrypt(account.accessToken);

  try {
    const res = await axios.get(`${base}/${account.metaAdAccountId}`, { params: { access_token: token, fields: 'name,account_status,currency' } });
    report.add('Meta accepts the stored access token', true, `name=${res.data?.name || '?'}, account_status=${res.data?.account_status ?? '?'}, currency=${res.data?.currency || '?'}`);
    if (res.data?.currency && account.currency && res.data.currency !== account.currency) report.add('Currency matches', false, `Meta says ${res.data.currency}, the platform has ${account.currency}.`);
  } catch (err) { report.add('Meta accepts the stored access token', false, msg(err)); return report; }

  // Meta ads link to the workspace's website; the platform refuses to build without one. Read-only check, so a dry run finds it too.
  const org = await models.Organization.findByPk(orgId);
  if (!org?.website) { report.add('Workspace has a website', false, `Workspace #${orgId} has no website set. Add one in the workspace settings; Meta ads link to it.`); return report; }
  report.add('Workspace has a website', true, org.website);
  const pageRow = await models.SocialAccount.findOne({ where: { id: pageId, organizationId: orgId } });
  if (!pageRow) { report.add('Facebook Page is connected', false, `Social account #${pageId} is not a connected Page in workspace #${orgId}.`); return report; }
  report.add('Facebook Page is connected', true, pageRow.platformAccountId);

  if (!go) {
    report.add('Dry run', true, `Would create ONE paused campaign "[LIVE CHECK]" with one ad set and one ad (daily budget ${budget}), read it back, then delete it. Run again with --go to do it.`);
    return report;
  }

  installGuard();
  const made = { draft: null, creative: null, metaCampaignId: null, name: null };
  let removePageStandIn = null;
  let lastMetaError = '';
  const errorWatch = axios.interceptors.response.use((r) => r, (e) => { if (/graph\.facebook\.com/.test(e?.config?.url || '')) lastMetaError = metaErrorDetail(e.config.url, e.response?.data) || lastMetaError; return Promise.reject(e); });
  try {
    installGuardNote(report);
    if (assumePageEligible) {
      removePageStandIn = installPageStandIn({ metaAdAccountId: account.metaAdAccountId, pagePlatformId: pageRow.platformAccountId });
      report.add('Page check simulated (sandbox only)', true, `Meta's sandbox lists no Pages for its ad account, so the platform's "is this Page allowed for this ad account" read is answered locally with Page ${pageRow.platformAccountId}. Nothing else is simulated.`);
    }
    made.creative = await Creative.create({ organizationId: orgId, creativeType: 'social_post', prompt: 'live sandbox check', aspectRatio: '1:1', status: 'completed', imageUrl, reviewed: true });
    await profiles.refresh('creative', await Creative.findByPk(made.creative.id));
    // the image quality gate applies here too: whoever runs this with --go approves their own test picture, recorded like any other manual approval
    const gate = require('../../src/services/assetGate.service');
    const [testImage] = await gate.statesFor(orgId, 'creative', made.creative.id);
    if (testImage) await require('../../src/services/assetApproval.service').approve(orgId, userId, testImage.versionId);
    const name = `[LIVE CHECK ${new Date(now()).toISOString().slice(0, 16)}]`;
    made.name = name;
    made.draft = await CampaignDraft.create({
      organizationId: orgId, adAccountId: account.id, pageId, createdByUserId: userId, status: 'draft', objective: 'OUTCOME_TRAFFIC', name, currency: account.currency || 'USD',
      endDate: new Date(now() + 3 * 86400000).toISOString().slice(0, 10), budgetAmount: budget, specialAdCategory: 'NONE', budgetStrategy: 'ABO', budgetType: 'DAILY',
    });
    const adSet = await CampaignDraftAdSet.create({ campaignDraftId: made.draft.id, name: 'Live check ad set', budgetAmount: budget, allocationPercent: 100, targeting: { geo_locations: { countries: ['US'] }, age_min: 18, age_max: 65 }, optimizationGoal: 'LINK_CLICKS', billingEvent: 'IMPRESSIONS', placement: 'automatic' });
    await CampaignDraftAd.create({ campaignDraftAdSetId: adSet.id, name: 'Live check ad', creativeSourceType: 'creative', creativeSourceId: made.creative.id, headline: 'Live check', primaryText: 'A paused test ad. It is never delivered.', description: 'Test', ctaType: 'LEARN_MORE' });
    report.add('Draft prepared', true, `${name}, daily budget ${budget}`);

    let approved;
    try { approved = await builder.approveDraft(orgId, userId, made.draft.id); } catch (err) { made.metaCampaignId = (await CampaignDraft.findByPk(made.draft.id))?.metaCampaignId || null; throw Object.assign(new Error(`The platform's own approval was refused or failed: ${msg(err)}`), { step: 'Create through the platform\'s approval code' }); }
    made.metaCampaignId = approved.metaCampaignId;
    report.add('Create through the platform\'s approval code', true, `campaign ${approved.metaCampaignId}`);

    const read = async (path, fields) => (await axios.get(`${base}/${path}`, { params: { access_token: token, fields } })).data;
    const campaign = await read(approved.metaCampaignId, 'name,status,effective_status,objective');
    report.add('Campaign read back and PAUSED', campaign.status === 'PAUSED', `status=${campaign.status}, effective_status=${campaign.effective_status}, objective=${campaign.objective}`);
    const sets = (await read(`${approved.metaCampaignId}/adsets`, 'name,status')).data || [];
    report.add('Ad set read back and PAUSED', sets.length >= 1 && sets.every((s) => s.status === 'PAUSED'), sets.map((s) => `${s.name}:${s.status}`).join(', ') || 'none found');
    const ads = (await read(`${approved.metaCampaignId}/ads`, 'name,status')).data || [];
    report.add('Ad read back and PAUSED', ads.length >= 1 && ads.every((a) => a.status === 'PAUSED'), ads.map((a) => `${a.name}:${a.status}`).join(', ') || 'none found');
  } catch (err) {
    report.add(err.step || 'A step failed', false, `${msg(err)}${lastMetaError ? ` | ${lastMetaError}` : ''}`);
  } finally {
    axios.interceptors.response.eject(errorWatch);
    if (removePageStandIn) removePageStandIn();
    // always leave nothing behind: the campaign on Meta (its ad sets and ads go with it), then our own rows
    // A lost answer can leave a campaign on Meta that we never got the id of: look for it by its (unique, time-stamped) name.
    if (!made.metaCampaignId && made.name) {
      try {
        const found = (await axios.get(`${base}/${account.metaAdAccountId}/campaigns`, { params: { access_token: token, fields: 'id,name', filtering: JSON.stringify([{ field: 'name', operator: 'EQUAL', value: made.name }]) } })).data?.data || [];
        if (found[0]) { made.metaCampaignId = found[0].id; report.add('Cleanup: found a campaign created by a lost answer', true, found[0].id); }
      } catch (err) { report.add('Cleanup: look for a campaign by name', false, `${msg(err)} - check the test account for a campaign called "${made.name}".`); }
    }
    if (made.metaCampaignId) {
      try { await axios.delete(`${base}/${made.metaCampaignId}`, { params: { access_token: token } }); report.add('Cleanup: campaign deleted on Meta', true, made.metaCampaignId); } catch (err) { report.add('Cleanup: campaign deleted on Meta', false, `${msg(err)} - delete campaign ${made.metaCampaignId} by hand in the test account.`); }
    }
    try {
      if (made.draft) {
        const sets = await CampaignDraftAdSet.findAll({ where: { campaignDraftId: made.draft.id } });
        for (const s of sets) await CampaignDraftAd.destroy({ where: { campaignDraftAdSetId: s.id } });
        await CampaignDraftAdSet.destroy({ where: { campaignDraftId: made.draft.id } });
        await CampaignDraft.destroy({ where: { id: made.draft.id } });
      }
      if (made.creative) { await CreativeAssetProfile.destroy({ where: { organizationId: orgId, assetType: 'creative', assetId: made.creative.id } }); await Creative.destroy({ where: { id: made.creative.id } }); }
      report.add('Cleanup: draft rows removed', true);
    } catch (err) { report.add('Cleanup: draft rows removed', false, msg(err)); }
  }
  return report;
};
const installGuardNote = (report) => report.add('Spend guard on the HTTP client', true, 'Any request for ACTIVE (Meta) or ENABLED (Google) is refused before it is sent.');

// ---------------------------------------------------------------------------------------------------------------------------------------------------------------------
const runGoogle = async ({ orgId, userId, adAccountId, finalUrl, budget, go = false, env = process.env, models = require('../../src/models'), services = null, now = () => Date.now() }) => {
  const report = makeReport();
  const { GoogleAdAccount, GoogleCampaignDraft, GoogleCampaignDraftAdGroup, GoogleCampaignDraftAd } = models;
  const { decrypt } = require('../../src/utils/tokenEncryption.util');
  const { googleAdsHeaders } = require('../../src/utils/googleAdsHeaders.util');
  const builder = services?.builder || require('../../src/services/googleCampaignBuilder.service');
  const config = require('../../src/config/env');
  const base = `https://googleads.googleapis.com/${config.google.adsApiVersion}`;

  const account = await GoogleAdAccount.unscoped().findOne({ where: { id: adAccountId, organizationId: orgId } });
  if (!account) { report.add('Find the ad account', false, `Ad account #${adAccountId} is not in workspace #${orgId}.`); return report; }
  const problems = gates({ platform: 'google', accountKey: account.googleCustomerId, env });
  if (problems.length) { report.add('Safety checks', false, problems.join(' ')); return report; }
  report.add('Safety checks', true, `Confirmed test account ${account.googleCustomerId}; allow-listed.`);
  const customer = digits(account.googleCustomerId);

  let headers;
  try {
    const tokenRes = await axios.post('https://oauth2.googleapis.com/token', null, { params: { client_id: config.google.adsClientId, client_secret: config.google.adsClientSecret, refresh_token: decrypt(account.refreshToken), grant_type: 'refresh_token' } });
    headers = googleAdsHeaders(tokenRes.data.access_token, account.loginCustomerId);
    report.add('Google accepts the stored refresh token', true);
  } catch (err) { report.add('Google accepts the stored refresh token', false, msg(err)); return report; }
  const search = async (query) => (await axios.post(`${base}/customers/${customer}/googleAds:search`, { query }, { headers })).data.results || [];

  // Google's own word on whether this is a test account is the hard gate: if it cannot be proven, nothing is created.
  try {
    const [row] = await search('SELECT customer.id, customer.descriptive_name, customer.currency_code, customer.test_account FROM customer LIMIT 1');
    const isTest = row?.customer?.testAccount === true || row?.customer?.test_account === true;
    report.add('Google reports this as a TEST account', isTest, `name=${row?.customer?.descriptiveName || '?'}, currency=${row?.customer?.currencyCode || '?'}, test_account=${isTest}`);
    if (!isTest) return report;
  } catch (err) { report.add('Google reports this as a TEST account', false, `${msg(err)} - without proof it is a test account, nothing is created.`); return report; }

  if (!go) {
    report.add('Dry run', true, `Would create ONE paused Search campaign "[LIVE CHECK]" (daily budget ${budget}) with one ad group, keyword and ad, read it back, then remove it. Run again with --go to do it.`);
    return report;
  }

  installGuard();
  const made = { draft: null, resourceName: null, name: null };
  try {
    installGuardNote(report);
    const name = `[LIVE CHECK ${new Date(now()).toISOString().slice(0, 16)}]`;
    made.name = name;
    made.draft = await GoogleCampaignDraft.create({
      organizationId: orgId, adAccountId: account.id, createdByUserId: userId, name, advertisingChannelType: 'SEARCH', dailyBudget: budget, currency: account.currencyCode || 'USD', status: 'draft',
      endDate: new Date(now() + 3 * 86400000).toISOString().slice(0, 10), containsEuPoliticalAdvertising: false,
    });
    const group = await GoogleCampaignDraftAdGroup.create({ campaignDraftId: made.draft.id, name: 'Live check group', keywords: [{ text: 'live check test keyword', matchType: 'PHRASE' }] });
    await GoogleCampaignDraftAd.create({ campaignDraftAdGroupId: group.id, finalUrl, headlines: ['Live check one', 'Live check two', 'Live check three'], descriptions: ['A paused test ad that is never shown.', 'It is removed straight after the check.'] });
    report.add('Draft prepared', true, `${name}, daily budget ${budget}`);

    let approved;
    try { approved = await builder.approveDraft(orgId, userId, made.draft.id); } catch (err) { made.resourceName = (await GoogleCampaignDraft.findByPk(made.draft.id))?.googleCampaignId || null; throw Object.assign(new Error(`The platform's own approval was refused or failed: ${msg(err)}`), { step: 'Create through the platform\'s approval code' }); }
    made.resourceName = approved.googleCampaignId;
    report.add('Create through the platform\'s approval code', true, `campaign ${approved.googleCampaignId}`);

    const rn = String(approved.googleCampaignId).startsWith('customers/') ? approved.googleCampaignId : `customers/${customer}/campaigns/${approved.googleCampaignId}`;
    made.resourceName = rn;
    const [row] = await search(`SELECT campaign.id, campaign.name, campaign.status FROM campaign WHERE campaign.resource_name = '${rn}'`);
    report.add('Campaign read back and PAUSED', row?.campaign?.status === 'PAUSED', `status=${row?.campaign?.status || 'not found'}`);
    const ads = await search(`SELECT ad_group_ad.status FROM ad_group_ad WHERE campaign.resource_name = '${rn}' AND ad_group_ad.status != 'REMOVED'`);
    report.add('Ad created', ads.length >= 1, `${ads.length} ad(s)`);
  } catch (err) {
    report.add(err.step || 'A step failed', false, msg(err));
  } finally {
    if (!made.resourceName && made.name) {
      try {
        const found = await search(`SELECT campaign.resource_name, campaign.status FROM campaign WHERE campaign.name = '${made.name.replace(/'/g, "\\'")}' AND campaign.status != 'REMOVED'`);
        if (found[0]?.campaign?.resourceName) { made.resourceName = found[0].campaign.resourceName; report.add('Cleanup: found a campaign created by a lost answer', true, made.resourceName); }
      } catch (err) { report.add('Cleanup: look for a campaign by name', false, `${msg(err)} - check the test account for a campaign called "${made.name}".`); }
    }
    if (made.resourceName) {
      try { await axios.post(`${base}/customers/${customer}/campaigns:mutate`, { operations: [{ remove: made.resourceName }] }, { headers }); report.add('Cleanup: campaign removed on Google', true, made.resourceName); } catch (err) { report.add('Cleanup: campaign removed on Google', false, `${msg(err)} - remove ${made.resourceName} by hand in the test account.`); }
    }
    try {
      if (made.draft) {
        const groups = await GoogleCampaignDraftAdGroup.findAll({ where: { campaignDraftId: made.draft.id } });
        for (const g of groups) await GoogleCampaignDraftAd.destroy({ where: { campaignDraftAdGroupId: g.id } });
        await GoogleCampaignDraftAdGroup.destroy({ where: { campaignDraftId: made.draft.id } });
        await GoogleCampaignDraft.destroy({ where: { id: made.draft.id } });
      }
      report.add('Cleanup: draft rows removed', true);
    } catch (err) { report.add('Cleanup: draft rows removed', false, msg(err)); }
  }
  return report;
};

// ---------------------------------------------------------------------------------------------------------------------------------------------------------------------
// Meta does not always list a sandbox ad account when someone connects (it is returned by /me/adaccounts only for some logins). This adds it by hand: it reads the account straight from
// Meta using the login this workspace already connected, and, only with --go, saves ONE ad-account row. It never creates anything on Meta, and it is refused unless the account is on the
// allow-list, so a real ad account cannot be registered (or later used) by mistake.
const registerMetaSandbox = async ({ orgId, userId, sandboxAccountId, fromAdAccountId = null, token = null, go = false, env = process.env, models = require('../../src/models') }) => {
  const report = makeReport();
  const { MetaAdAccount } = models;
  const { decrypt } = require('../../src/utils/tokenEncryption.util');
  const config = require('../../src/config/env');
  const base = `https://graph.facebook.com/${config.meta.marketingApiVersion}`;
  const actId = `act_${digits(sandboxAccountId)}`;

  const problems = gates({ platform: 'meta', accountKey: actId, env });
  if (problems.length) { report.add('Safety checks', false, problems.join(' ')); return report; }
  report.add('Safety checks', true, `Confirmed test account ${actId}; allow-listed.`);

  // The login to use: a token the person generated for the sandbox (Graph API Explorer), else the one already saved with a connected ad account of this workspace.
  let accessToken = token; let borrowed = null;
  if (accessToken) {
    report.add('Using the access token you supplied', true, 'it is saved encrypted with the ad account, like any connected login. Graph API Explorer tokens are short-lived (about an hour or two), so run the live check soon after.');
  } else {
    const where = { organizationId: orgId, status: 'connected', ...(fromAdAccountId ? { id: fromAdAccountId } : {}) };
    const lender = await MetaAdAccount.unscoped().findOne({ where, order: [['updatedAt', 'DESC']] });
    if (!lender) { report.add('Find a connected Meta login in this workspace', false, 'Connect Meta Ads in the platform first (Ads > Campaigns > Manage), then run this again.'); return report; }
    report.add('Find a connected Meta login in this workspace', true, `using the login saved with ad account #${lender.id} (${lender.metaAdAccountId})`);
    if (lender.metaAdAccountId === actId) { report.add('Already registered', true, `Ad account #${lender.id} is already this sandbox account.`); return report; }
    accessToken = decrypt(lender.accessToken); borrowed = lender.accessToken;
  }

  let info;
  try {
    const res = await axios.get(`${base}/${actId}`, { params: { access_token: accessToken, fields: 'id,name,currency,timezone_name,account_status' } });
    info = res.data;
    if (!info?.id) throw new Error('Meta returned no account details.');
    report.add('Meta lets this login read the sandbox account', true, `name=${info.name}, account_status=${info.account_status}, currency=${info.currency}`);
  } catch (err) { report.add('Meta lets this login read the sandbox account', false, `${msg(err)} - the login must have a role on the sandbox account and have granted ads_management and ads_read. If this login was saved from the normal Connect screen, generate a token in Graph API Explorer and pass it with LIVE_SANDBOX_META_TOKEN (see LIVE_SANDBOX.md).`); return report; }

  if (!go) { report.add('Dry run', true, `Would save the sandbox account ${actId} ("${info.name}") in workspace #${orgId}, reusing that login. Run again with --go to do it.`); return report; }
  try {
    const existing = await MetaAdAccount.unscoped().findOne({ where: { organizationId: orgId, metaAdAccountId: info.id } });
    const values = { name: info.name, currency: info.currency, timezoneName: info.timezone_name, accountStatus: String(info.account_status), accessToken: borrowed || require('../../src/utils/tokenEncryption.util').encrypt(accessToken), status: 'connected' };
    const row = existing ? await existing.update(values) : await MetaAdAccount.create({ organizationId: orgId, metaAdAccountId: info.id, connectedByUserId: userId, ...values });
    report.add('Sandbox ad account saved in the platform', true, `ad account id #${row.id} (${info.id})  <- use this number as --ad-account`);
  } catch (err) { report.add('Sandbox ad account saved in the platform', false, msg(err)); }
  return report;
};

const format = (report) => report.steps.map((s) => `${s.ok ? '  PASS' : '  FAIL'}  ${s.step}${s.detail ? ` - ${s.detail}` : ''}`).join('\n');

module.exports = { VERSION, CONFIRM, gates, spendProblem, installGuard, installPageStandIn, metaErrorDetail, runMeta, runGoogle, registerMetaSandbox, format };
