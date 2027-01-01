// The Admin panel (/admin). Pure helpers: nothing here talks to the network. The server checks every request; these only decide what to show.

// The six sections of the panel, then the list of who may use it. `needs` is any one of these permissions (none: every administrator).
export const ADMIN_SECTIONS = [
  { key: 'overview', href: '/admin', label: 'Overview' },
  { key: 'pricing', href: '/admin/pricing', label: 'Subscription & Pricing', needs: ['pricing.view'] },
  { key: 'credits', href: '/admin/credits', label: 'Credit Management', needs: ['credits.view'] },
  { key: 'providers', href: '/admin/providers', label: 'AI Provider & Cost', needs: ['providers.view'] },
  { key: 'customers', href: '/admin/customers', label: 'Users & Businesses', needs: ['customers.view'] },
  { key: 'transactions', href: '/admin/transactions', label: 'Transactions & Audit Logs', needs: ['transactions.view', 'audit.view'] },
  { key: 'checks', href: '/admin/checks', label: 'Checks', needs: ['system.check'] },
  { key: 'administrators', href: '/admin/administrators', label: 'Administrators', needs: ['admins.manage'] },
];
export const canSee = (section, permissions = []) => !section.needs || section.needs.some((p) => permissions.includes(p));
export const visibleSections = (permissions) => ADMIN_SECTIONS.filter((s) => canSee(s, permissions));
export const sectionByKey = (key) => ADMIN_SECTIONS.find((s) => s.key === key) || null;

const ACTION_WORDS = {
  'admin.bootstrapped': 'First Super Admin created',
  'pricing.backfilled': 'Copied current pricing into the database',
  'pricing.version_added': 'Pricing changed in the server configuration',
  'admin.invited': 'Invited an administrator',
  'admin.invitation_revoked': 'Cancelled an invitation',
  'admin.invitation_accepted': 'Accepted an invitation',
  'admin.member_changed': 'Changed an administrator’s access',
  'admin.mfa_enabled': 'Set up two-factor sign-in',
  'admin.mfa_reset': 'Reset two-factor sign-in',
  'admin.signed_in': 'Signed in to the panel',
  'admin.signin_failed': 'Failed sign-in',
  'admin.recovery_code_used': 'Used a recovery code',
  'pricing.published': 'Published a pricing change',
  'pricing.publish_cancelled': 'Cancelled a scheduled pricing change',
  'pricing.plan_applied': 'A scheduled plan change took effect',
  'pricing.change_applied': 'A scheduled pricing change took effect',
  'credits.added': 'Added credits to a business',
  'credits.removed': 'Removed credits from a business',
  'costs.rate_published': 'Saved a provider price',
  'costs.fx_published': 'Saved an exchange rate',
  'costs.rate_withdrawn': 'Withdrew a provider price',
  'costs.fx_withdrawn': 'Withdrew an exchange rate',
  'costs.recalculation_started': 'Started recalculating AI costs',
  'costs.recalculated': 'Recalculated AI costs',
  'costs.invoice_added': 'Entered a provider invoice',
  'costs.invoice_removed': 'Removed a provider invoice',
  'admin.owner_set': 'Set the primary owner',
  'pricing.prices_confirmed': 'Confirmed prices',
  'customers.user_suspended': 'Suspended a person',
  'customers.user_restored': 'Restored a person',
  'customers.business_suspended': 'Suspended a business',
  'customers.business_restored': 'Restored a business',
  'customers.free_access_given': 'Gave free access',
  'customers.free_access_ended': 'Ended free access',
};
export const actionLabel = (action) => ACTION_WORDS[action] || String(action || '').replace(/[._]/g, ' ');

const shown = (v) => (v === null || v === undefined || v === '' ? 'none' : typeof v === 'object' ? JSON.stringify(v) : String(v).replace(/_/g, ' '));
// "role: admin → analyst". Only what differs; when there is no earlier value, just the new one.
export const describeChange = (previous, next) => {
  const a = previous && typeof previous === 'object' ? previous : {};
  const b = next && typeof next === 'object' ? next : {};
  return [...new Set([...Object.keys(a), ...Object.keys(b)])]
    .filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]))
    .map((k) => (previous ? `${k}: ${shown(a[k])} → ${shown(b[k])}` : `${k}: ${shown(b[k])}`));
};

export const MEMBER_STATUS = { active: 'Active', suspended: 'Suspended', removed: 'Removed' };
export const INVITATION_STATE = { pending: 'Waiting', accepted: 'Accepted', revoked: 'Cancelled', expired: 'Expired' };

// Opening the panel or an admin invitation can mean a trip through sign-up and the verification email first. The destination is remembered in this
// browser for a day, and only ever a path inside /admin.
const KEY = 'adminDestination';
const KEEP_MS = 24 * 3600000;
export const isAdminPath = (path) => /^\/admin(\/[a-z-]+)?(\?token=[a-f0-9]{64})?$/.test(String(path || ''));
export const rememberAdminDestination = (path) => { try { if (isAdminPath(path)) window.localStorage.setItem(KEY, JSON.stringify({ path, at: Date.now() })); } catch { /* storage blocked */ } };
export const forgetAdminDestination = () => { try { window.localStorage.removeItem(KEY); } catch { /* nothing to do */ } };
export const adminDestination = () => {
  try {
    const kept = JSON.parse(window.localStorage.getItem(KEY));
    return kept && isAdminPath(kept.path) && Date.now() - kept.at < KEEP_MS ? kept.path : '';
  } catch { return ''; }
};
export const adminAcceptPath = (token) => `/admin/accept?token=${encodeURIComponent(token)}`;
