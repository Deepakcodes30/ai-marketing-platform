'use strict';

// Admin Phase 6: what each AI call cost us, saved with the price version used, and the provider invoices it is checked against.
// Additive only. Calls recorded before this have no cost: they show as unknown until prices are entered and the cost is filled in from the panel.
const COLUMNS = (S) => ({
  served_model: { type: S.STRING(80), allowNull: true }, // the model the provider says it used
  cost_micros: { type: S.BIGINT, allowNull: true }, // millionths of one unit of cost_currency
  cost_currency: { type: S.STRING(3), allowNull: true },
  cost_inr_micros: { type: S.BIGINT, allowNull: true },
  cost_state: { type: S.STRING(16), allowNull: true }, // priced | no_price | no_fx | unreported | charge_unknown
  rate_version_id: { type: S.INTEGER, allowNull: true },
  fx_version_id: { type: S.INTEGER, allowNull: true },
});

const { assertBackup } = require('../../services/rollbackGuard.service');

module.exports = {
  up: async (q, S) => {
    const have = await q.describeTable('ai_usage_events');
    for (const [name, def] of Object.entries(COLUMNS(S))) {
      if (!have[name]) await q.addColumn('ai_usage_events', name, def);
    }
    const tables = (await q.showAllTables()).map((t) => String(t.tableName || t));
    if (!tables.includes('provider_invoices')) {
      await q.createTable('provider_invoices', {
        id: { type: S.INTEGER, primaryKey: true, autoIncrement: true },
        provider: { type: S.STRING(40), allowNull: false },
        period_start: { type: S.DATEONLY, allowNull: false },
        period_end: { type: S.DATEONLY, allowNull: false },
        amount_micros: { type: S.BIGINT, allowNull: false },
        currency: { type: S.STRING(3), allowNull: false },
        invoice_ref: { type: S.STRING(120), allowNull: false },
        created_by: { type: S.INTEGER, allowNull: true },
        created_at: { type: S.DATE, allowNull: false },
      });
    }
  },
  down: async (q) => {
    const have = (await q.showAllTables()).map((t) => String(t.tableName || t));
    await assertBackup(q.sequelize, [
      ...(have.includes('provider_invoices') ? [['provider invoice(s)', 'SELECT COUNT(*) AS n FROM provider_invoices']] : []),
      ...((await q.describeTable('ai_usage_events')).cost_state ? [['saved AI cost(s)', "SELECT COUNT(*) AS n FROM ai_usage_events WHERE cost_state = 'priced'"]] : []),
    ]);
    await q.dropTable('provider_invoices').catch(() => {});
    const columns = await q.describeTable('ai_usage_events');
    for (const name of Object.keys(COLUMNS({ STRING: () => null }))) {
      if (columns[name]) await q.removeColumn('ai_usage_events', name);
    }
  },
};
