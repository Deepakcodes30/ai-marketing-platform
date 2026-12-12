// The saved audiences Meta holds for an ad account, as read back by the sync: a name, a kind (Meta's "subtype") and an approximate size. Read-only - they are made by the
// campaign builder or in Meta itself. These helpers say each one in plain words.

const KINDS = {
  WEBSITE: 'Website visitors',
  CUSTOM: 'Customer list',
  LOOKALIKE: 'Lookalike',
  ENGAGEMENT: 'People who engaged',
  VIDEO: 'Video viewers',
  APP: 'App users',
  OFFLINE_CONVERSION: 'Offline customers',
  CLAIM: 'Catalog / claim',
  PARTNER: 'Partner data',
  MANAGED: 'Managed by Meta',
  SEGMENT: 'Segment',
  FOX: 'Customer file (CRM)',
  DATA_SET: 'Data set',
};

export const kindLabel = (subtype) => {
  const key = String(subtype || '').trim().toUpperCase();
  if (!key) return 'Audience';
  return KINDS[key] || key.charAt(0) + key.slice(1).toLowerCase().replace(/_/g, ' ');
};

// Meta reports a count only when the audience is big enough to estimate; blank, zero or negative means it does not say.
export const sizeLabel = (n) => {
  const v = Number(n);
  if (n == null || n === '' || !Number.isFinite(v) || v <= 0) return 'Size not reported';
  return `about ${v.toLocaleString('en-IN')} people`;
};

// Only the audiences of one ad account, newest kinds of use first: auto-managed ones are kept with the rest; sorted by name so the list does not jump around.
export const forAccount = (audiences, accountId) => (Array.isArray(audiences) ? audiences : [])
  .filter((a) => Number(a.adAccountId != null ? a.adAccountId : a.adAccount && a.adAccount.id) === Number(accountId))
  .sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));

// Made by the campaign builder rather than by hand.
export const isAutoManaged = (a) => /auto-managed/i.test(String((a && a.name) || ''));

// "3 audiences" / "1 audience"
export const countLabel = (n) => `${n} ${n === 1 ? 'audience' : 'audiences'}`;
