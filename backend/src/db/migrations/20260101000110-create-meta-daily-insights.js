'use strict';

// Meta's insights were stored as rolling 30-day snapshots, which can't answer "how did this campaign do in its first 14 days" or "what changed after this action".
// One row per campaign per day fixes that.
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('meta_campaign_daily_insights', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      campaign_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'meta_campaigns', key: 'id' }, onDelete: 'CASCADE' },
      date: { type: Sequelize.DATEONLY, allowNull: false },
      spend: { type: Sequelize.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
      impressions: { type: Sequelize.BIGINT, allowNull: false, defaultValue: 0 },
      clicks: { type: Sequelize.BIGINT, allowNull: false, defaultValue: 0 },
      purchases: { type: Sequelize.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
      leads: { type: Sequelize.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
      revenue: { type: Sequelize.DECIMAL(14, 2), allowNull: false, defaultValue: 0 },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });
    await queryInterface.addIndex('meta_campaign_daily_insights', ['campaign_id', 'date'], { unique: true, name: 'uq_meta_campaign_daily' });
  },
  down: async (queryInterface) => queryInterface.dropTable('meta_campaign_daily_insights'),
};
