// Settings > Brand & Business, Connected accounts and Preferences each hold a few views of one subject, picked with ?view=.
// This is the one place that says which views exist and where each one lives.
export const BRAND_VIEWS = [
  { key: 'overview', label: 'Overview', note: 'What is set, and what is still missing' },
  { key: 'brand', label: 'Brand profile', note: 'Your name, mission, positioning and visual identity' },
  { key: 'voice', label: 'Brand voice', note: 'How your brand sounds: tone, words to use and avoid, writing rules' },
  { key: 'products', label: 'Products', note: 'Your real products' },
  { key: 'personas', label: 'Personas', note: 'Who you are writing to' },
  { key: 'competitors', label: 'Competitors', note: 'Who you are up against' },
  { key: 'language', label: 'Customer language', note: 'Real phrases and objections from customers' },
];
export const ACCOUNT_VIEWS = [
  { key: 'overview', label: 'Overview', note: 'Every connected account and its state' },
  { key: 'social', label: 'Social accounts', note: 'Connect, reconnect and remove social accounts' },
];
export const PREFERENCE_VIEWS = [
  { key: 'preferences', label: 'AI autonomy', note: 'How much the AI may do without asking' },
  { key: 'profile', label: 'Your profile', note: 'Your name and password' },
];

const first = (v) => (Array.isArray(v) ? v[0] : v);
// The view that opens: the one asked for if it exists, otherwise the first.
export const settingsView = (views, key) => views.find((v) => v.key === first(key)) || views[0];
export const viewHref = (base, key) => `${base}?view=${key}`;
export const BRAND_BASE = '/settings';
export const ACCOUNTS_BASE = '/settings/accounts';
export const PREFERENCES_BASE = '/settings/preferences';
