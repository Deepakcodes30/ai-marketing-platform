// Turns an administrator's role into what they may do. Everything in the panel asks here, and nothing else reads config/adminRoles.js: routes, services, sign-in,
// the screens (through /admin/me). Today the six roles are fixed in that file. To let roles be made or changed in the panel later, `load` reads them from tables
// instead; no route, middleware or service has to change. What holds for any role, wherever it comes from, is decided here:
//   a role nobody knows, or a permission that is not in the catalogue, gives nothing
//   managing administrators belongs to the Super Admin alone and cannot be given to another role
const { PERMISSIONS, builtIn } = require('../../config/adminRoles');

const SUPER = 'super_admin';
const ONLY_SUPER = ['admins.manage'];
const KNOWN = new Set(Object.keys(PERMISSIONS));

// -> [{ key, label, permissions: [key], mfa: boolean, limits: {} }]. Asynchronous so that it can become a database read.
let load = async () => builtIn();

const all = async () => load();
const get = async (key) => (await all()).find((r) => r.key === key) || null;
const labels = async () => Object.fromEntries((await all()).map((r) => [r.key, r.label]));

const accessOf = async (key) => {
  const role = (await get(key)) || { key, label: key, permissions: [], mfa: true, limits: {} };
  const granted = new Set(role.permissions.filter((p) => KNOWN.has(p) && (key === SUPER || !ONLY_SUPER.includes(p))));
  return {
    role: key,
    label: role.label,
    permissions: Object.keys(PERMISSIONS).filter((p) => granted.has(p)),
    can: (permission) => granted.has(permission),
    mfaRequired: key === SUPER || !!role.mfa,
    limit: (name) => role.limits?.[name] ?? null, // null = no ceiling
  };
};

// A route that names a permission nobody can have is a mistake in the code: it stops the server from starting instead of locking everybody out quietly.
const assertKnown = (permission) => { if (!KNOWN.has(permission)) throw new Error(`Unknown admin permission: ${permission}`); };

// For tests, and for the day the roles come from the database.
const useSource = (source) => { const before = load; load = source; return () => { load = before; }; };

module.exports = { SUPER, all, get, labels, accessOf, assertKnown, useSource };
