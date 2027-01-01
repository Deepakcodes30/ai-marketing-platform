'use strict';

// Admin Phase 7: a person or a business can be suspended and restored. Who did it and why is in the audit log. Everyone starts active; additive only.
const TABLES = ['users', 'organizations'];

const { assertBackup } = require('../../services/rollbackGuard.service');

module.exports = {
  up: async (q, S) => {
    for (const table of TABLES) {
      const have = await q.describeTable(table);
      if (!have.status) await q.addColumn(table, 'status', { type: S.STRING(12), allowNull: false, defaultValue: 'active' }); // active | suspended
      if (!have.suspended_at) await q.addColumn(table, 'suspended_at', { type: S.DATE, allowNull: true });
      await q.addIndex(table, ['status'], { name: `ix_${table}_status` }).catch((e) => { if (!/Duplicate/i.test(e.message)) throw e; });
    }
  },
  down: async (q) => {
    const marked = [];
    for (const table of TABLES) if ((await q.describeTable(table)).status) marked.push([`suspension(s) in ${table}, who can then sign in and publish again`, `SELECT COUNT(*) AS n FROM ${table} WHERE status = 'suspended'`]);
    await assertBackup(q.sequelize, marked);
    for (const table of TABLES) {
      const have = await q.describeTable(table);
      await q.removeIndex(table, `ix_${table}_status`).catch(() => {});
      for (const column of ['suspended_at', 'status']) if (have[column]) await q.removeColumn(table, column);
    }
  },
};
