// Pure helpers for old addresses: build the new URL without losing the visitor's query string or #section, and count how often old addresses are still used.
import { legacyRoute } from '../constants/legacyRoutes';

const toPairs = (query) => Object.entries(query || {}).flatMap(([k, v]) => (Array.isArray(v) ? v : [v]).filter((x) => x !== undefined && x !== null).map((x) => [k, String(x)]));

// target: the new address (may carry its own query/hash). query: the old address's query. hash: the old address's "#...".
// Parameters the target sets itself win; every other parameter from the old address is kept, in order.
export const withQuery = (target, query, hash = '') => {
  const [beforeHash, targetHash = ''] = String(target).split('#');
  const [path, targetQs = ''] = beforeHash.split('?');
  const own = new URLSearchParams(targetQs);
  const merged = new URLSearchParams(own);
  for (const [k, v] of toPairs(query)) if (!own.has(k)) merged.append(k, v);
  const qs = merged.toString();
  const h = targetHash || String(hash || '').replace(/^#/, '');
  return `${path}${qs ? `?${qs}` : ''}${h ? `#${h}` : ''}`;
};

// Where an old address goes, or null when it is not a redirected one.
export const redirectTarget = (from, query, hash) => {
  const r = legacyRoute(from);
  return r && r.redirect ? withQuery(r.to, query, hash) : null;
};

// ?create=campaign on Ads opens Create campaign (the Drafts view); every other parameter goes along.
export const createIntentTarget = (query) => {
  if (!query || query.create !== 'campaign') return null;
  const { create, ...rest } = query; // eslint-disable-line no-unused-vars
  return withQuery('/ads/campaigns?view=drafts', rest);
};

// Usage of old addresses, kept in this browser only (there is no server endpoint for it). Never throws.
const KEY = 'legacyRouteHits';
export const recordLegacyHit = (from, storage) => {
  try {
    const s = storage || (typeof window !== 'undefined' ? window.localStorage : null);
    if (!s) return null;
    const all = JSON.parse(s.getItem(KEY) || '{}');
    const prev = all[from] || { count: 0 };
    all[from] = { count: prev.count + 1, last: new Date().toISOString() };
    s.setItem(KEY, JSON.stringify(all));
    if (typeof window !== 'undefined' && window.dispatchEvent && typeof CustomEvent !== 'undefined') window.dispatchEvent(new CustomEvent('legacy-route', { detail: { from } }));
    return all[from];
  } catch (e) { return null; }
};
export const legacyHits = (storage) => {
  try { const s = storage || window.localStorage; return JSON.parse(s.getItem(KEY) || '{}'); } catch (e) { return {}; }
};
