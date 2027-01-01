'use strict';

// The primary owner of the Admin panel: the Super Admin created on the server, whom no other administrator can change. true for that one person and NULL for
// everyone else, so the unique index allows exactly one.
const { assertBackup } = require('../../services/rollbackGuard.service');

module.exports = {
  up: async (q, S) => {
    const have = await q.describeTable('admin_members');
    if (!have.is_primary_owner) await q.addColumn('admin_members', 'is_primary_owner', { type: S.BOOLEAN, allowNull: true });
    await q.addIndex('admin_members', ['is_primary_owner'], { unique: true, name: 'am_primary_owner' }).catch((e) => { if (!/Duplicate key name/i.test(e.message)) throw e; });

    // An installation that already has its first Super Admin: the audit log says who that was. If that person is no longer an active Super Admin nobody is
    // chosen here; the owner is then set on the server (npm run admin -- set-owner).
    const [[{ n }]] = await q.sequelize.query('SELECT COUNT(*) AS n FROM admin_members WHERE is_primary_owner IS NOT NULL');
    if (Number(n)) return;
    const [[first]] = await q.sequelize.query("SELECT target_user_id AS userId FROM admin_audit_log WHERE action = 'admin.bootstrapped' ORDER BY id ASC LIMIT 1");
    if (first) await q.sequelize.query("UPDATE admin_members SET is_primary_owner = 1 WHERE user_id = ? AND role = 'super_admin' AND status = 'active'", { replacements: [first.userId] });
  },
  down: async (q) => {
    if ((await q.describeTable('admin_members')).is_primary_owner) await assertBackup(q.sequelize, [['primary owner mark, which protects that person', 'SELECT COUNT(*) AS n FROM admin_members WHERE is_primary_owner = 1']]);
    await q.removeIndex('admin_members', 'am_primary_owner').catch(() => {});
    const have = await q.describeTable('admin_members');
    if (have.is_primary_owner) await q.removeColumn('admin_members', 'is_primary_owner');
  },
};
