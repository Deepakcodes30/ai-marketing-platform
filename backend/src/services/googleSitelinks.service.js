// Sitelinks for Google Search campaigns: the extra links under an ad (About us, Shop, Contact...), each with its own text, an optional two-line description and its own page.
//
// PROPOSED, never invented: every sitelink points at a page the platform really knows about - the business's product pages and the pages its website import found.
// No AI is called and no address is made up. The wording is plain and comes from the page itself (a product's name, a category's name, "About us" for an about page), and a person
// can change any of it before approving. Nothing reaches Google until the campaign is approved.
//
// Google's limits, enforced here and again by Google: link text 1-25 characters; a description is two lines of 1-35 characters, and either both are given or neither.
// At least two sitelinks must exist for any to show, so fewer than two are never created. (Google shows up to six on a results page.)
const AppError = require('../errors/AppError');
const { cleanDestinationUrl } = require('../utils/destinationUrl.util');
const { registrableDomain, sameSite } = require('../utils/siteMatch.util');

const LIMITS = { TEXT: 25, DESCRIPTION: 35, MIN: 2, MAX: 6 };

// ---- cleaning what a person (or this service) put in ----------------------------------------------------------------------------------------------------------------------
const squash = (v) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim();

// Returns { sitelink } or { problem }. `where` names the sitelink in a message ("Sitelink 2").
const cleanOne = (raw, where = 'This sitelink') => {
  const linkText = squash(raw && raw.linkText);
  let description1 = squash(raw && raw.description1);
  let description2 = squash(raw && raw.description2);
  if (!linkText) return { problem: `${where} needs link text, the words people see (up to ${LIMITS.TEXT} characters).` };
  if (linkText.length > LIMITS.TEXT) return { problem: `${where}: the link text "${linkText}" is ${linkText.length} characters; Google allows up to ${LIMITS.TEXT}.` };
  if (/!/.test(linkText + description1 + description2)) return { problem: `${where}: Google does not allow exclamation marks in sitelinks.` };
  if (Boolean(description1) !== Boolean(description2)) return { problem: `${where}: give both description lines or neither - Google needs both.` };
  if (description1 && (description1.length > LIMITS.DESCRIPTION || description2.length > LIMITS.DESCRIPTION)) return { problem: `${where}: each description line can be up to ${LIMITS.DESCRIPTION} characters.` };
  let finalUrl;
  try { finalUrl = cleanDestinationUrl(raw && raw.finalUrl); } catch (err) { return { problem: `${where}: ${err.message}` }; }
  if (!finalUrl) return { problem: `${where} needs a page to link to.` };
  if (!description1) { description1 = null; description2 = null; }
  return { sitelink: { linkText, description1, description2, finalUrl, kind: squash(raw && raw.kind).slice(0, 20) || 'custom', edited: !!(raw && raw.edited) } };
};

// The whole list a person saved. Throws one plain message for the first problem; otherwise returns the cleaned list.
const cleanList = (list) => {
  if (!Array.isArray(list)) throw new AppError('Sitelinks must be a list.', 400, 'VALIDATION_ERROR');
  if (list.length > LIMITS.MAX) throw new AppError(`Use at most ${LIMITS.MAX} sitelinks - Google shows no more than that on one results page.`, 400, 'VALIDATION_ERROR');
  const out = [];
  const texts = new Set();
  const pages = new Set();
  list.forEach((raw, i) => {
    const r = cleanOne(raw, `Sitelink ${i + 1}`);
    if (r.problem) throw new AppError(r.problem, 400, 'VALIDATION_ERROR');
    const t = r.sitelink.linkText.toLowerCase();
    const p = pageKey(r.sitelink.finalUrl);
    if (texts.has(t)) throw new AppError(`Sitelink ${i + 1}: "${r.sitelink.linkText}" is used twice. Each sitelink needs its own words.`, 400, 'VALIDATION_ERROR');
    if (pages.has(p)) throw new AppError(`Sitelink ${i + 1}: that page is already used by another sitelink. Each sitelink should lead somewhere different.`, 400, 'VALIDATION_ERROR');
    texts.add(t); pages.add(p);
    out.push(r.sitelink);
  });
  return out;
};

// ---- finding the pages ------------------------------------------------------------------------------------------------------------------------------------------------
const pageKey = (url) => { try { const u = new URL(url); return `${u.hostname.replace(/^www\./, '').toLowerCase()}${decodeURIComponent(u.pathname).replace(/\/+$/, '').toLowerCase()}${u.search}`; } catch { return String(url).toLowerCase(); } };
const pathOf = (url) => { try { return decodeURIComponent(new URL(url).pathname).toLowerCase().replace(/\/+$/, ''); } catch { return ''; } };

// Pages that make no sense under an ad: the cart and account, legal pages, files, feeds, admin, thank-you pages, paged lists.
const NEVER = /(^|\/)(cart|checkout|checkouts|account|accounts|login|log-in|signin|sign-in|register|signup|sign-up|logout|search|wp-admin|wp-login|wp-json|feed|rss|admin|cdn|apps|api|unsubscribe|thank-?you|order-confirmation|orders?|404|privacy|privacy-policy|terms|terms-of-service|terms-and-conditions|tos|cookies?|cookie-policy|sitemap)(\/|$)|\.(pdf|jpe?g|png|gif|svg|webp|xml|json|zip|css|js|txt|mp4)$|(^|\/)(tag|tags|author|page|category-page)\/[^/]*$|\/page\/\d+/;

const KINDS = [
  // order = how they are listed on the draft; weight = how much each is wanted
  { kind: 'collection', re: /(^|\/)(collections?|categor(?:y|ies)|shop|store|catalog(?:ue)?|range|products)(\/|$)/, weight: 5, max: 2, desc: ['Browse the full range', 'Find the right one for you'] },
  { kind: 'services', re: /(^|\/)(services?|solutions?|what-we-do|offerings?|treatments?|programs?|classes|courses)(\/|$)/, weight: 5, max: 2, desc: ['See what we offer', 'Services for your needs'] },
  { kind: 'pricing', re: /(^|\/)(pricing|prices|plans|packages|rates|fees)(\/|$)/, weight: 4, max: 1, desc: ['See plans and pricing', 'Find the option that fits'] },
  { kind: 'product', re: null, weight: 3, max: 3, desc: ['See details and options', 'Find the right fit for you'] },
  { kind: 'reviews', re: /(^|\/)(reviews?|testimonials?|customer-stories|case-studies|results|success-stories)(\/|$)/, weight: 4, max: 1, desc: ['See what customers say', 'Read their experiences'] },
  { kind: 'about', re: /(^|\/)(about|about-us|our-story|story|who-we-are|our-team|team|company)(\/|$)/, weight: 4, max: 1, desc: ['Learn who we are', 'and what we do'] },
  { kind: 'shipping', re: /(^|\/)(shipping|delivery|returns?|refunds?|shipping-policy|refund-policy|return-policy|shipping-returns)(\/|$)/, weight: 3, max: 1, desc: ['Delivery and returns explained', 'Know what to expect'] },
  { kind: 'faq', re: /(^|\/)(faqs?|help|support|questions)(\/|$)/, weight: 3, max: 1, desc: ['Answers to common questions', 'Find what you need to know'] },
  { kind: 'contact', re: /(^|\/)(contact|contact-us|get-in-touch|book|booking|quote|get-a-quote|enquir(?:y|e)|visit-us|locations?|stores?-locator)(\/|$)/, weight: 4, max: 1, desc: ['Questions or a quote?', 'Get in touch with our team'] },
  { kind: 'blog', re: /(^|\/)(blog|blogs|guides?|articles?|journal|news|learn|resources|tips)(\/|$)/, weight: 2, max: 1, desc: ['Tips, guides and ideas', 'Read our latest articles'] },
];
const ORDER = ['collection', 'services', 'pricing', 'product', 'reviews', 'about', 'shipping', 'faq', 'contact', 'blog', 'page'];
const KIND_BY = Object.fromEntries(KINDS.map((k) => [k.kind, k]));
const FIXED_TEXT = { about: 'About Us', contact: 'Contact Us', reviews: 'Customer Reviews', faq: 'FAQs', blog: 'Guides & Tips', pricing: 'Pricing', services: 'Our Services', shipping: 'Shipping & Returns' };
const WHY = {
  collection: 'A category page of your site', services: 'Your services page', pricing: 'Your pricing page', product: 'A product from your catalog', reviews: 'Your reviews page',
  about: 'Your about page', shipping: 'Your delivery and returns page', faq: 'Your help page', contact: 'Your contact page', blog: 'Your articles or guides', page: 'A page of your site',
};

const titleCase = (s) => s.replace(/\b([a-z])([a-z']*)/g, (m, a, b) => a.toUpperCase() + b);
// "rain-proof-backpacks" -> "Rain Proof Backpacks". Returns '' for a slug that says nothing (an id, a hash, only digits).
const humanise = (slug) => {
  const s = squash(String(slug || '').replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[-_+]+/g, ' ').replace(/[^\p{L}\p{N}\s&']/gu, ' '));
  if (!s || /^\d+$/.test(s) || (/\d/.test(s) && s.replace(/\D/g, '').length > s.length / 2) || /^[a-f0-9]{8,}$/i.test(s)) return '';
  return titleCase(s.toLowerCase());
};

// Fit words into the limit at a word boundary ("Leather Weekender Duffle Bag" -> "Leather Weekender Duffle"); '' when what is left is too short to mean anything.
const fit = (text, max = LIMITS.TEXT) => {
  const s = squash(text);
  if (s.length <= max) return s;
  const words = s.split(' ');
  let out = '';
  for (const w of words) { const next = out ? `${out} ${w}` : w; if (next.length > max) break; out = next; }
  out = out.replace(/[\s,&:;\-–—/|]+$/g, '').replace(/\s+(and|or|with|for|the|a|an|of|in|to)$/i, '');
  return out.length >= 6 ? out : '';
};

const classify = (path) => {
  if (/(^|\/)products?\/[^/]+$/.test(path)) return 'product'; // one item, even though "products" also names the listing page
  for (const k of KINDS) if (k.re && k.re.test(path)) return k.kind;
  return 'page';
};

const goalWords = (text) => new Set(String(text || '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 4));
const overlap = (words, text) => { if (!words.size) return 0; const t = String(text || '').toLowerCase(); let n = 0; words.forEach((w) => { if (t.includes(w)) n += 1; }); return Math.min(n, 3); };

// All pages the platform knows about that could be a sitelink: { url, kind, linkText, description1, description2, why, score }. `exclude` are page addresses never offered (the ads' own pages).
// context: the Business Brain context ({ products, latestImport }). siteUrl: the business's main address - only pages on that site are offered.
const candidatePages = ({ context, siteUrl, exclude = [], goal = '' }) => {
  if (!registrableDomain(siteUrl)) return [];
  const seen = new Set(exclude.map(pageKey));
  seen.add(pageKey(siteUrl));
  const words = goalWords(goal);
  const out = [];
  const consider = (url, { name, category } = {}) => {
    let u; try { u = new URL(url); } catch { return; }
    if (!/^https?:$/.test(u.protocol) || u.href.length > 2000 || !sameSite(u.href, siteUrl)) return;
    u.hash = '';
    const path = pathOf(u.href);
    if (!path || path === '/' || NEVER.test(path)) return;
    const key = pageKey(u.href);
    if (seen.has(key)) return;
    const kind = name ? 'product' : classify(path);
    const slug = path.split('/').filter(Boolean).pop() || '';
    let linkText = '';
    if (name) linkText = fit(name) || fit(humanise(slug));
    else if (kind === 'product') linkText = fit(humanise(slug));
    else if (FIXED_TEXT[kind]) linkText = FIXED_TEXT[kind];
    else if (kind === 'collection') linkText = /^(all|shop|store|products?|catalog(?:ue)?|collections?|range)$/.test(slug) ? 'Shop All' : fit(humanise(slug));
    else linkText = fit(humanise(slug));
    if (!linkText) return;
    seen.add(key);
    const d = KIND_BY[kind] && KIND_BY[kind].desc;
    out.push({
      url: u.href, kind, linkText, description1: d ? d[0] : null, description2: d ? d[1] : null, why: WHY[kind] || WHY.page,
      score: (KIND_BY[kind] ? KIND_BY[kind].weight : 1) + overlap(words, `${name || ''} ${category || ''} ${slug.replace(/-/g, ' ')}`) * 1.5,
    });
  };
  for (const p of (context && context.products) || []) if (p && p.url) consider(p.url, { name: p.name, category: p.category });
  for (const url of (context && context.latestImport && context.latestImport.pagesScraped) || []) if (typeof url === 'string') consider(url);
  return out;
};

// The proposal: the most useful few, never two of the same words or the same page, at most `max` of each kind, listed in a sensible order.
const propose = ({ context, siteUrl, exclude = [], goal = '', max = 6 }) => {
  const pool = candidatePages({ context, siteUrl, exclude, goal }).sort((a, b) => b.score - a.score);
  const chosen = [];
  const perKind = {};
  const texts = new Set();
  for (const c of pool) {
    if (chosen.length >= max) break;
    const cap = KIND_BY[c.kind] ? KIND_BY[c.kind].max : 1;
    if ((perKind[c.kind] || 0) >= cap || texts.has(c.linkText.toLowerCase())) continue;
    perKind[c.kind] = (perKind[c.kind] || 0) + 1; texts.add(c.linkText.toLowerCase());
    chosen.push(c);
  }
  chosen.sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) || b.score - a.score);
  // fewer than two cannot be shown by Google, so proposing one would only promise something that never appears
  if (chosen.length < LIMITS.MIN) return [];
  return chosen.map((c) => ({ linkText: c.linkText, description1: c.description1, description2: c.description2, finalUrl: c.url, kind: c.kind, edited: false }));
};

// Pages still free to add to a draft's list, in the same shape (with `why`), best first.
const suggestions = ({ context, siteUrl, used = [], exclude = [], goal = '' }) => {
  const usedTexts = new Set(used.map((s) => String(s.linkText).toLowerCase()));
  return candidatePages({ context, siteUrl, exclude: [...exclude, ...used.map((s) => s.finalUrl)], goal })
    .filter((c) => !usedTexts.has(c.linkText.toLowerCase()))
    .sort((a, b) => b.score - a.score)
    .slice(0, 30)
    .map((c) => ({ linkText: c.linkText, description1: c.description1, description2: c.description2, finalUrl: c.url, kind: c.kind, why: c.why, edited: false }));
};

module.exports = { LIMITS, cleanOne, cleanList, propose, suggestions, candidatePages, humanise, fit, classify, pageKey };
