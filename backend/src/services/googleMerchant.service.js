// Retail Performance Max: a Performance Max campaign can advertise the products of a Merchant Center account that is linked to the Google Ads account (Google builds the product
// ads from the product feed). This reads which Merchant Centers are linked and chooses one; it never invents an id - the choice is always one Google itself lists.
const AppError = require('../errors/AppError');

const FEED_LABEL = /^[A-Za-z0-9_-]{1,20}$/;

// `q` runs a Google Ads query and returns its rows (the builder's own lookup). A product link is an accepted link between this Google Ads account and a Merchant Center
// (an invitation not yet accepted is a different resource and never appears here). Google names no Merchant Center in this view, so a link is known by its id.
const list = async (q) => {
  const rows = await q("SELECT product_link.merchant_center.merchant_center_id FROM product_link WHERE product_link.type = 'MERCHANT_CENTER'");
  const seen = new Set();
  return rows.map((r) => String(r.productLink?.merchantCenter?.merchantCenterId || '')).filter((id) => /^\d+$/.test(id))
    .map((id) => ({ id, name: '' })).filter((l) => (seen.has(l.id) ? false : seen.add(l.id)));
};

const cleanFeedLabel = (value) => {
  if (value == null || value === '') return null;
  const v = String(value).trim();
  if (!FEED_LABEL.test(v)) throw new AppError('A feed label is up to 20 letters, numbers, hyphens or underscores, exactly as it is named in Merchant Center.', 400, 'VALIDATION_ERROR');
  return v;
};

// { merchant: {id, name}, feedLabel, reason } or null when nothing is linked. `want` carries a person's choice. A Merchant Center the person names that is not linked is an error.
// With several linked and no choice, the one whose name matches the business is used, otherwise the first - and the reason says it was not a choice between equals.
const choose = (links, want = {}, businessName = '') => {
  const feedLabel = cleanFeedLabel(want.feedLabel);
  if (!links.length) return null;
  if (want.merchantId) {
    const link = links.find((l) => l.id === String(want.merchantId));
    if (!link) throw new AppError('That Merchant Center is not linked to this Google Ads account. Link it in Google Ads first, or pick one from the list.', 400, 'VALIDATION_ERROR');
    return { merchant: link, feedLabel, reason: { source: 'person', lines: [`You chose the Merchant Center ${link.name ? `"${link.name}" ` : ''}(account ${link.id}).`] } };
  }
  const norm = (t) => String(t || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const byName = businessName ? links.find((l) => norm(l.name) && norm(l.name) === norm(businessName)) : null;
  const link = byName || links[0];
  const why = links.length === 1 ? 'It is the only Merchant Center linked to this Google Ads account.' : byName ? 'Its name matches your business.' : `${links.length} are linked and none matches your business name, so the first was used. You can change it on the draft.`;
  return { merchant: link, feedLabel, reason: { source: 'rules', lines: [`The campaign advertises the products of the Merchant Center ${link.name ? `"${link.name}" ` : ''}(account ${link.id}).`, why] } };
};

module.exports = { list, choose, cleanFeedLabel };
