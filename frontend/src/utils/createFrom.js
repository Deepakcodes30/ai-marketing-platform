// "Create something for this": a link from a product, an audience or a content pillar to the Create form for a post, a carousel or a video, with that thing already
// chosen. The link carries only the id (?product=, ?persona=, ?pillar=); the form picks the matching entry from the person's own lists, and ignores an id that is not there.
import { createHref } from './createContent';

export const CREATE_KINDS = [{ type: 'post', label: 'Post' }, { type: 'carousel', label: 'Carousel' }, { type: 'video', label: 'Video' }];
const PARAM = { productId: 'product', personaId: 'persona', pillarId: 'pillar' };

const idOf = (v) => { const n = Number(Array.isArray(v) ? v[0] : v); return Number.isInteger(n) && n > 0 ? n : null; };

// -> '/content/library?type=carousels&product=7'
export const createFromHref = (type, { productId, personaId, pillarId } = {}) => {
  const params = Object.entries({ productId, personaId, pillarId }).map(([k, v]) => [PARAM[k], idOf(v)]).filter(([, v]) => v).map(([k, v]) => `${k}=${v}`);
  return `${createHref(type)}${params.length ? `&${params.join('&')}` : ''}`;
};

// What the person asked for in the address, kept only when it is one of their own products, audiences or pillars -> a patch for the form, or null.
export const prefillFromQuery = (query, { products = [], personas = [], pillars = [] } = {}) => {
  const q = query || {};
  const has = (list, id) => !!id && (list || []).some((x) => Number(x.id) === id);
  const productId = idOf(q.product); const personaId = idOf(q.persona); const pillarId = idOf(q.pillar);
  const patch = {};
  if (has(products, productId)) patch.productId = String(productId);
  if (has(personas, personaId)) patch.personaId = String(personaId);
  if (has(pillars, pillarId)) patch.pillarId = String(pillarId);
  return Object.keys(patch).length ? patch : null;
};
export const hasPrefillQuery = (query) => !!(query && (query.product || query.persona || query.pillar));

// The same address with the prefill removed, so a reload or a later visit does not apply it again.
export const withoutPrefill = (query) => { const { product, persona, pillar, ...rest } = query || {}; return rest; }; // eslint-disable-line no-unused-vars

// "product Leather backpack · audience Commuters" - what a link started the form with, in words, for a note above the form.
export const startedFromList = ({ product, persona, pillar } = {}) => [
  product && `product ${product.name}`, persona && `audience ${persona.name}`, pillar && `pillar ${pillar.name}`,
].filter(Boolean);
