'use strict';

// Foreign keys between records that only make sense together (see services/tableLinks.service.js for the list and for what is left out on purpose).
// No row is changed. A link whose data does not fit is skipped and named; the Checks page keeps saying so until it is added (npm run db:links).
const links = require('../../services/tableLinks.service');

module.exports = {
  up: async (q, S) => {
    await q.changeColumn('subscription_terms', 'payment_id', { type: S.BIGINT, allowNull: true }); // the same type as billing_payments.id, which a link needs
    const { added, skipped } = await links.add(q.sequelize);
    console.log(`[table links] added ${added.length}`);
    for (const s of skipped) console.warn(`[table links] NOT added: ${s.name} (${s.strays} row(s) name something that no longer exists)`);
  },
  down: async (q, S) => {
    await links.remove(q.sequelize);
    await q.changeColumn('subscription_terms', 'payment_id', { type: S.INTEGER, allowNull: true });
  },
};
