// The Settings areas that are not Brand & Business, as plain functions of data the app already has. Settings holds configuration, not marketing work: every row says
// what is set and opens the page where it is changed. Nothing is invented - notification preferences do not exist in the product yet, so nothing here pretends they do.
// (The team and its invitations live on Settings > Workspace.)
import { connection, connectionText } from './ads';

const PLATFORM_NAMES = { facebook: 'Facebook', instagram: 'Instagram', linkedin: 'LinkedIn', twitter: 'X', x: 'X', tiktok: 'TikTok', youtube: 'YouTube' };
const pname = (p) => PLATFORM_NAMES[String(p || '').toLowerCase()] || (p ? String(p).charAt(0).toUpperCase() + String(p).slice(1) : 'Social account');

const adRow = (key, label, list, href) => {
  const c = connection(list);
  return { key, label, group: 'ads', state: c.state, detail: c.state === 'unknown' ? '' : connectionText(c, label), href, action: c.state === 'none' ? 'Connect' : c.state === 'reconnect' || c.state === 'partial' ? 'Reconnect' : 'Manage' };
};
// A paused social account was paused on purpose, so it is "paused", not a problem.
const socialState = (a) => (a.status === 'connected' ? 'connected' : a.status === 'paused' ? 'paused' : 'reconnect');

// Connected Accounts: Meta ads, Google ads, and each social account, with a way to connect, reconnect or manage it on the page that already does that.
export const accountsOverview = ({ social, meta, google, stores }) => {
  const soc = Array.isArray(social) ? social.filter(Boolean) : null;
  const rows = [
    { ...adRow('meta', 'Meta ads', meta, '/ads/campaigns?view=manage&platform=meta'), manageIn: 'Ads' },
    { ...adRow('google', 'Google ads', google, '/ads/campaigns?view=manage&platform=google'), manageIn: 'Ads' },
  ];
  if (soc === null) rows.push({ key: 'social', label: 'Social accounts', group: 'social', state: 'unknown', detail: '', href: '/settings/accounts?view=social', action: 'Manage' });
  else if (soc.length === 0) rows.push({ key: 'social', label: 'Social accounts', group: 'social', state: 'none', detail: 'No social account is connected', href: '/settings/accounts?view=social', action: 'Connect' });
  else for (const a of soc) rows.push({ key: `social:${a.id || a.platform}`, label: pname(a.platform), group: 'social', state: socialState(a), detail: `${a.accountName || 'Account'}${a.status === 'paused' ? ' - paused' : a.status !== 'connected' ? ' - needs reconnecting' : ''}`, href: '/settings/accounts?view=social', action: socialState(a) === 'reconnect' ? 'Reconnect' : 'Manage' });
  // Online stores (optional: the caller passes the connections, null while loading, or leaves it out)
  if (stores === null) rows.push({ key: 'store', label: 'Online store', group: 'store', state: 'unknown', detail: '', href: '/settings/accounts?view=stores', action: 'Manage' });
  else if (Array.isArray(stores)) {
    if (stores.length === 0) rows.push({ key: 'store', label: 'Online store', group: 'store', state: 'none', detail: 'No store is connected. Connect one so real sales are reported to Meta.', href: '/settings/accounts?view=stores', action: 'Connect' });
    else for (const c of stores) rows.push({ key: `store:${c.id}`, label: c.shopDomain, group: 'store', state: c.status === 'connected' ? 'connected' : 'reconnect', detail: c.status === 'connected' ? (c.sendToMeta ? 'Sending purchases to Meta' : 'Purchases are not being sent to Meta') : 'Disconnected', href: '/settings/accounts?view=stores', action: c.status === 'connected' ? 'Manage' : 'Reconnect' });
  }
  return rows;
};
export const needsReconnect = (rows) => rows.filter((r) => r.state === 'reconnect' || r.state === 'partial').length;

// Workspace: the business, who the person is in it, and the plan. `plan` is undefined while unknown, null when the organization has none.
export const workspaceOverview = (org, plan) => {
  if (!org) return null;
  return {
    name: org.name || '', industry: org.industry || null, country: org.country || null,
    role: org.role ? String(org.role).charAt(0).toUpperCase() + String(org.role).slice(1) : null,
    plan: plan === undefined ? undefined : plan === null ? { name: null, detail: 'No plan limits are set, so every feature is available.' } : { name: plan.name || 'Plan', detail: plan.description || null, features: Array.isArray(plan.features) ? plan.features.map((f) => f.name || f.key).filter(Boolean) : [] },
  };
};
