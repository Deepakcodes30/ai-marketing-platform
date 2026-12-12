// The page an ad sends people to. These rules mirror the server's (backend utils/destinationUrl.util.js) so a mistake is shown as the person types, not after a
// round trip; the server checks again and has the last word.

export const MAX_LINK_LENGTH = 2000;

// { ok, url, problem }. A blank input is fine and means "use the default" (url is null).
export const checkLink = (input) => {
  const raw = String(input == null ? '' : input).trim();
  if (!raw) return { ok: true, url: null, problem: '' };
  const fail = (problem) => ({ ok: false, url: null, problem });
  if (/\s/.test(raw)) return fail('That link has a space in it. Paste the full address of the page, for example https://yourshop.com/products/blue-bag.');
  if (raw.length > MAX_LINK_LENGTH) return fail(`That link is too long (the limit is ${MAX_LINK_LENGTH} characters). Use the page's shorter address.`);
  if (/^[a-z][a-z0-9+.-]*:/i.test(raw) && !/^https?:\/\//i.test(raw)) return fail('A destination link must start with http:// or https://.');
  let u;
  try { u = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`); } catch { return fail('That does not look like a web address. Paste the full address of the page, for example https://yourshop.com/products/blue-bag.'); }
  if (u.username || u.password) return fail('A destination link cannot contain a username or password.');
  const host = u.hostname.toLowerCase();
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) return fail('That address only works on your own computer, so people could not open it. Use your live website address.');
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(':')) return fail("Use your website's name (like yourshop.com), not a numeric address.");
  if (!host.includes('.')) return fail('That address has no website name in it (like yourshop.com).');
  return { ok: true, url: u.toString(), problem: '' };
};

// "https://shop.com/p/1" -> "shop.com/p/1" (for reading, not for sending)
// A link is only ever made clickable when it is a web address; anything else (a javascript: or data: address that got into saved data) stays plain text.
export const safeHref = (url) => (/^https?:\/\//i.test(String(url || '')) ? String(url) : undefined);
export const shownLink = (url) => String(url || '').replace(/^https?:\/\//i, '').replace(/\/$/, '');

// Where an ad goes, in words: its own link, else the fallback (the business website), else nothing yet.
export const whereItGoes = (own, fallback) => {
  if (own) return { url: own, own: true, text: shownLink(own) };
  if (fallback) return { url: fallback, own: false, text: shownLink(fallback) };
  return { url: null, own: false, text: '' };
};

// Product pages the person already has, for the suggestions list.
export const productLinks = (products) => (Array.isArray(products) ? products : [])
  .filter((p) => p && typeof p.url === 'string' && /^https?:\/\//i.test(p.url))
  .map((p) => ({ name: p.name || shownLink(p.url), url: p.url }));

// Is this a link on a different site from the business's own? (Allowed - a person may sell elsewhere - but worth saying.)
export const isOtherSite = (url, website) => {
  try {
    const host = (u) => new URL(/^https?:\/\//i.test(u) ? u : `https://${u}`).hostname.replace(/^www\./, '').toLowerCase();
    return !!url && !!website && host(url) !== host(website);
  } catch { return false; }
};
