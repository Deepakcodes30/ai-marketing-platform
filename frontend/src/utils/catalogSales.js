// Catalog sales, for the draft screens: a Meta sales campaign promoting the products of a catalog, and a Google Performance Max campaign advertising a Merchant Center's products.
// The rules mirror the server's (backend services/googleMerchant.service.js); the server checks again.

export const FEED_LABEL_MAX = 20;

// A feed label is the name of one feed in Merchant Center: letters, numbers, hyphens and underscores. Empty is fine (all feeds of that Merchant Center).
export const checkFeedLabel = (value) => {
  const v = String(value || '').trim();
  if (!v) return '';
  if (v.length > FEED_LABEL_MAX) return `A feed label is up to ${FEED_LABEL_MAX} characters; this one is ${v.length}.`;
  if (!/^[A-Za-z0-9_-]+$/.test(v)) return 'A feed label can use letters, numbers, hyphens and underscores only, exactly as it is named in Merchant Center.';
  return '';
};

// One line saying what a Meta sales campaign promotes.
export const catalogLine = (draft) => {
  if (!draft || !draft.catalogId) return 'This campaign uses your own pictures, not a product catalog.';
  const set = draft.productSetName ? `"${draft.productSetName}"` : 'a product set';
  return `Catalog ads: shows people products from ${set} in your catalog "${draft.catalogName || draft.catalogId}".`;
};

// One line saying what a Performance Max campaign advertises.
export const retailLine = (draft) => {
  if (!draft || !draft.merchantId) return 'Not connected to a product feed.';
  const name = draft.merchantName ? `"${draft.merchantName}" ` : '';
  return `Product ads: advertises the products of your Merchant Center ${name}(account ${draft.merchantId})${draft.feedLabel ? `, feed ${draft.feedLabel}` : ''}.`;
};

// Only a sales campaign outside a Special Ad Category can use a catalog.
export const canUseCatalog = (draft) => Boolean(draft) && draft.objective === 'OUTCOME_SALES' && (!draft.specialAdCategory || draft.specialAdCategory === 'NONE');
