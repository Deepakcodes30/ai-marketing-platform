// The rules behind "Advanced settings" / "More options", as plain functions. The idea: a form opens with only what most people need, everything else is one
// click away, nothing is removed, and a hidden choice that is no longer at its default is never invisible - the closed button says how many were changed.
const norm = (v) => (Array.isArray(v) ? [...v].map(String).sort().join('|') : v === undefined || v === null || v === false ? '' : String(v).trim());

// Which of `keys` hold something other than their default. `defaults` is optional (missing means empty/off).
export const changedKeys = (values, keys, defaults = {}) => keys.filter((k) => norm(values && values[k]) !== norm(defaults[k]));

export const changedLabel = (n) => (n > 0 ? `${n} changed` : '');

// Which hidden fields exist for a content type, so the count only mentions fields the person could actually see when they open it.
export const CONTENT_ADVANCED = {
  post: ['pillarId', 'personaId', 'productId', 'tone', 'hookStyle', 'cta', 'direction'],
  carousel: ['pillarId', 'personaId', 'productId', 'tone', 'cta', 'archetype', 'backdrop', 'useProductPhoto', 'direction'],
  video: ['pillarId', 'personaId', 'productId', 'scriptType', 'voiceover', 'direction'],
};
export const contentAdvancedChanged = (form) => changedKeys(form, CONTENT_ADVANCED[form && form.type] || [], { scriptType: 'reels', backdrop: 'auto', useProductPhoto: true });

// Campaign extras: the end date (a sensible default is pre-filled) and the special ad category.
export const campaignExtrasChanged = ({ endDate, special }, defaultEnd) => changedKeys({ endDate, special }, ['endDate', 'special'], { endDate: defaultEnd, special: 'NONE' });
