'use strict';

// The hourly "expire old credits" sweep asks for lots by expiry date alone; the existing index starts with organization_id, so it scanned the whole index. This lets it seek.
module.exports = {
  up: async (queryInterface) => { await queryInterface.addIndex('credit_lots', ['expires_at', 'remaining'], { name: 'ix_credit_lots_expiry_sweep' }); },
  down: async (queryInterface) => { await queryInterface.removeIndex('credit_lots', 'ix_credit_lots_expiry_sweep'); },
};
