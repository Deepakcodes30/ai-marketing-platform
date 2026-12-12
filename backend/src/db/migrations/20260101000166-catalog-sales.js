'use strict';

// Catalog sales: a Meta campaign can promote the products of a catalog (Advantage+ catalog ads) and a Google Performance Max campaign can be a retail campaign
// fed by a linked Merchant Center. Every existing draft stays what it was: no catalog, no Merchant Center.
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.addColumn('campaign_drafts', 'catalog_id', { type: Sequelize.STRING(64), allowNull: true });
    await queryInterface.addColumn('campaign_drafts', 'catalog_name', { type: Sequelize.STRING(255), allowNull: true });
    await queryInterface.addColumn('campaign_drafts', 'product_set_id', { type: Sequelize.STRING(64), allowNull: true });
    await queryInterface.addColumn('campaign_drafts', 'product_set_name', { type: Sequelize.STRING(255), allowNull: true });
    await queryInterface.addColumn('campaign_drafts', 'catalog_reason', { type: Sequelize.JSON, allowNull: true });
    await queryInterface.addColumn('google_campaign_drafts', 'merchant_id', { type: Sequelize.STRING(32), allowNull: true });
    await queryInterface.addColumn('google_campaign_drafts', 'merchant_name', { type: Sequelize.STRING(255), allowNull: true });
    await queryInterface.addColumn('google_campaign_drafts', 'feed_label', { type: Sequelize.STRING(20), allowNull: true });
    await queryInterface.addColumn('google_campaign_drafts', 'retail_reason', { type: Sequelize.JSON, allowNull: true });
  },
  down: async (queryInterface) => {
    for (const c of ['catalog_id', 'catalog_name', 'product_set_id', 'product_set_name', 'catalog_reason']) await queryInterface.removeColumn('campaign_drafts', c);
    for (const c of ['merchant_id', 'merchant_name', 'feed_label', 'retail_reason']) await queryInterface.removeColumn('google_campaign_drafts', c);
  },
};
