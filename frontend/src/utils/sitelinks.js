// Sitelinks: the extra links shown under a Google Search ad. These rules mirror the server's (backend services/googleSitelinks.service.js) so a mistake is shown as the person
// types; the server checks again and has the last word.
import { checkLink, shownLink } from './destinationLink';

export const LIMITS = { TEXT: 25, DESCRIPTION: 35, MIN: 2, MAX: 6 };

const squash = (v) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim();

// '' when the sitelink is fine, otherwise what is wrong, in words. `row` is { linkText, description1, description2, finalUrl }.
export const checkSitelink = (row) => {
  const text = squash(row && row.linkText);
  const d1 = squash(row && row.description1);
  const d2 = squash(row && row.description2);
  if (!text) return `Write the words people will see (up to ${LIMITS.TEXT} characters).`;
  if (text.length > LIMITS.TEXT) return `The link text is ${text.length} characters; Google allows up to ${LIMITS.TEXT}.`;
  if (/!/.test(`${text}${d1}${d2}`)) return 'Google does not allow exclamation marks in sitelinks.';
  if (Boolean(d1) !== Boolean(d2)) return 'Give both description lines or neither - Google needs both.';
  if (d1 && (d1.length > LIMITS.DESCRIPTION || d2.length > LIMITS.DESCRIPTION)) return `Each description line can be up to ${LIMITS.DESCRIPTION} characters.`;
  if (!squash(row && row.finalUrl)) return 'Choose the page this sitelink goes to.';
  const link = checkLink(row.finalUrl);
  if (!link.ok) return link.problem;
  return '';
};

// The problem with the list as a whole (too many, the same words or page twice), or ''.
export const listProblem = (rows) => {
  const list = Array.isArray(rows) ? rows : [];
  if (list.length > LIMITS.MAX) return `Use at most ${LIMITS.MAX} sitelinks - Google shows no more than that on one results page.`;
  const texts = new Set();
  const pages = new Set();
  for (let i = 0; i < list.length; i += 1) {
    const t = squash(list[i].linkText).toLowerCase();
    const p = shownLink(checkLink(list[i].finalUrl).url || list[i].finalUrl || '').toLowerCase().replace(/^www\./, '');
    if (t && texts.has(t)) return `"${squash(list[i].linkText)}" is used twice. Each sitelink needs its own words.`;
    if (p && pages.has(p)) return `Two sitelinks go to the same page (${shownLink(list[i].finalUrl)}). Each should lead somewhere different.`;
    if (t) texts.add(t);
    if (p) pages.add(p);
  }
  return '';
};

// What is sent to the server: trimmed words, both description lines or neither, the page address cleaned (https added when it was left out).
export const toPayload = (rows) => (Array.isArray(rows) ? rows : []).map((r) => {
  const d1 = squash(r.description1);
  const d2 = squash(r.description2);
  return { linkText: squash(r.linkText), description1: d1 && d2 ? d1 : null, description2: d1 && d2 ? d2 : null, finalUrl: checkLink(r.finalUrl).url || squash(r.finalUrl), kind: r.kind || 'custom' };
});

export const summaryLine = (list) => {
  const n = Array.isArray(list) ? list.length : 0;
  if (n === 0) return 'No sitelinks yet';
  if (n < LIMITS.MIN) return '1 sitelink - Google shows none until there are at least 2';
  return `${n} sitelinks`;
};

export const KIND_LABELS = {
  collection: 'Category', services: 'Services', pricing: 'Pricing', product: 'Product', reviews: 'Reviews', about: 'About', shipping: 'Delivery', faq: 'Help', contact: 'Contact', blog: 'Articles', page: 'Page', custom: 'Your own',
};
export const kindLabel = (kind) => KIND_LABELS[kind] || KIND_LABELS.custom;

// After approval: what happened to them on Google. { tone: 'ok'|'warn', text } or null when there is nothing to say.
export const outcomeNote = (outcome) => {
  if (!outcome || typeof outcome !== 'object') return null;
  if (outcome.error) return { tone: 'warn', text: `${outcome.error} The campaign itself was created. You can add sitelinks in Google Ads.` };
  if (outcome.wanted > 0 && outcome.created === outcome.wanted) return { tone: 'ok', text: outcome.wanted === 1 ? 'The sitelink was added to the campaign.' : `All ${outcome.wanted} sitelinks were added to the campaign.` };
  return null;
};

export const blankRow = () => ({ linkText: '', description1: '', description2: '', finalUrl: '', kind: 'custom' });
