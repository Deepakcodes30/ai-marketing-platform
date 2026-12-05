// Ads > Campaigns, Creative and Insights each hold several views, picked with ?view= (and ?platform= where the view depends on Meta or Google).
// This is the one place that says which views exist, which belong to one platform only, and where a view lives.
// Campaigns is organised by platform first: Meta and Google each have the same four views (every one of them about that platform only), and Optimization sits beside
// them because it covers both platforms together. `general: true` marks a view that does not belong to one platform.
export const CAMPAIGN_VIEWS = [
  { key: 'running', label: 'Running', note: 'What is running and what you have drafted' },
  { key: 'manage', label: 'Manage', note: 'Connect an ad account, sync, and see every campaign, ad set and ad' },
  { key: 'plans', label: 'Plans', note: 'Saved AI campaign plans' },
  { key: 'drafts', label: 'Drafts', note: 'Build, review, approve and publish campaign drafts' },
  { key: 'optimization', label: 'Optimization', general: true, note: 'How much the AI may change on its own, for every platform' },
];
// The views that belong to a platform (everything except the general ones), and the general ones that sit beside the platforms.
export const platformViews = (views = CAMPAIGN_VIEWS) => views.filter((v) => !v.general);
export const generalViews = (views = CAMPAIGN_VIEWS) => views.filter((v) => v.general);
export const CREATIVE_VIEWS = [
  { key: 'summary', label: 'Summary', note: 'What is working and what to make next' },
  { key: 'copy', label: 'Ad copy', only: 'meta', note: 'Write ad copy variations' },
  { key: 'analysis', label: 'Ad analysis', note: 'Every launched ad, tagged and tied to its results' },
  { key: 'dna', label: 'Creative DNA', only: 'meta', note: 'What makes your winning ads win' },
];
export const INSIGHT_VIEWS = [
  { key: 'summary', label: 'Summary', note: 'What the AI noticed' },
  { key: 'search', label: 'Search intelligence', only: 'google', note: 'What people searched and what it cost' },
];

const first = (v) => (Array.isArray(v) ? v[0] : v);
// The views that make sense for a platform (some exist for one platform only).
export const viewsFor = (views, platform) => views.filter((v) => !v.only || v.only === platform);
// The view that opens: the one asked for if it exists for this platform, otherwise the first.
export const adsView = (views, key, platform) => { const list = viewsFor(views, platform); return list.find((v) => v.key === first(key)) || list[0]; };
export const viewHref = (area, key, platform) => `/ads/${area}?view=${key}${platform ? `&platform=${platform}` : ''}`;
