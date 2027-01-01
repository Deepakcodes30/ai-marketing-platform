// The six roles of the Admin panel and what each may do. Only services/admin/roles.service.js reads this; everything else asks that service.
const ROLES = {
  super_admin: 'Super Admin',
  admin: 'Admin',
  finance_admin: 'Finance Admin',
  operations_admin: 'Operations Admin',
  support_admin: 'Support Admin',
  analyst: 'Analyst',
};

// Two-factor sign-in is mandatory for these. Anyone else may switch it on, and is then asked for it every time.
const MFA_ROLES = ['super_admin', 'finance_admin'];

const S = 'super_admin'; const A = 'admin'; const F = 'finance_admin'; const O = 'operations_admin'; const H = 'support_admin'; const R = 'analyst';
const PERMISSIONS = {
  'admins.manage': [S],
  'pricing.view': [S, A, F, R],
  'pricing.publish': [S, A, F],
  'credits.view': [S, A, F, H, R],
  'credits.adjust': [S, A, F, H],
  'access.complimentary': [S, A, O],
  'providers.view': [S, A, F, R],
  'providers.manage': [S, A, F],
  'customers.view': [S, A, F, O, H, R],
  'customers.pii.view': [S, A, F, O, H], // names, emails and sign-in details of customers, and what the team wrote about them
  'accounts.suspend': [S, A, O],
  'transactions.view': [S, A, F, R],
  'audit.view': [S, A],
  'system.check': [S, A, F, O], // the Checks page: setup, records and background jobs
};

// The largest single credit adjustment, where a role has a ceiling.
const LIMITS = { support_admin: { creditAdjustment: 100 } };

const can = (role, permission) => (PERMISSIONS[permission] || []).includes(role);
const permissionsOf = (role) => Object.keys(PERMISSIONS).filter((p) => can(role, p));

const builtIn = () => Object.keys(ROLES).map((key) => ({ key, label: ROLES[key], permissions: permissionsOf(key), mfa: MFA_ROLES.includes(key), limits: LIMITS[key] || {} }));

module.exports = { ROLES, MFA_ROLES, PERMISSIONS, LIMITS, can, permissionsOf, builtIn };
