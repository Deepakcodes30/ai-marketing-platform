'use strict';

// Admin Phase 5: publishing action costs, credit packs and credit rules. A published version is never edited; what happened to it (applied, cancelled) is
// recorded in one row beside it. Additive only: nothing existing changes.
module.exports = {
  up: async (q, S) => {
    const have = (await q.showAllTables()).map((t) => String(t.tableName || t));
    if (!have.includes('price_version_events')) {
      await q.createTable('price_version_events', {
        id: { type: S.INTEGER, primaryKey: true, autoIncrement: true },
        kind: { type: S.STRING(10), allowNull: false },
        version_id: { type: S.INTEGER, allowNull: false },
        event: { type: S.STRING(10), allowNull: false },
        actor_user_id: { type: S.INTEGER, allowNull: true },
        created_at: { type: S.DATE, allowNull: false },
      });
    }
    // one outcome per version: it can never be both applied and cancelled
    await q.addIndex('price_version_events', ['kind', 'version_id'], { unique: true, name: 'prve_kind_version' }).catch((e) => { if (!/Duplicate/i.test(e.message)) throw e; });
  },
  down: async (q) => {
    // Without it a cancelled price would count again, so once something has been published or cancelled it stays. Earlier versions of the code simply do not read it.
    const [[used]] = await q.sequelize.query('SELECT COUNT(*) AS n FROM price_version_events');
    if (Number(used.n)) { console.log('Price history is in use: kept.'); return; }
    await q.dropTable('price_version_events');
  },
};
