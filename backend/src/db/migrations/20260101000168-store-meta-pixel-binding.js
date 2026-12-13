'use strict';

// Each store reports its purchases to ONE Meta ad account and Pixel that the owner chose (before, it was "the first connected account with a Pixel"). Every order remembers the account and
// Pixel it was pinned to, so changing the store's choice later never silently re-routes purchases that were already on their way somewhere.
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.addColumn('store_connections', 'meta_ad_account_id', { type: Sequelize.INTEGER, allowNull: true });
    await queryInterface.addColumn('store_connections', 'meta_pixel_id', { type: Sequelize.STRING(64), allowNull: true });
    await queryInterface.addColumn('store_connections', 'meta_pixel_name', { type: Sequelize.STRING(255), allowNull: true });
    await queryInterface.addColumn('store_orders', 'meta_ad_account_id', { type: Sequelize.INTEGER, allowNull: true });
    await queryInterface.addColumn('store_orders', 'meta_pixel_id', { type: Sequelize.STRING(64), allowNull: true });
    // Stores that already work keep working: where a workspace has exactly one connected ad account with a Pixel chosen, that is where its purchases were going, so that is the choice.
    // With more than one, nothing is guessed: those stores ask to be set up.
    await queryInterface.sequelize.query(`
      UPDATE store_connections sc
      JOIN (SELECT organization_id, MIN(id) AS account_id, MAX(primary_pixel_id) AS pixel_id FROM meta_ad_accounts
            WHERE status = 'connected' AND primary_pixel_id IS NOT NULL GROUP BY organization_id HAVING COUNT(*) = 1) m ON m.organization_id = sc.organization_id
      SET sc.meta_ad_account_id = m.account_id, sc.meta_pixel_id = m.pixel_id
      WHERE sc.meta_ad_account_id IS NULL`);
  },
  down: async (queryInterface) => {
    for (const c of ['meta_ad_account_id', 'meta_pixel_id', 'meta_pixel_name']) await queryInterface.removeColumn('store_connections', c);
    for (const c of ['meta_ad_account_id', 'meta_pixel_id']) await queryInterface.removeColumn('store_orders', c);
  },
};
