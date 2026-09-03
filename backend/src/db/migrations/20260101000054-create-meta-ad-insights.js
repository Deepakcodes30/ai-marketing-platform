'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('meta_ad_insights', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      ad_id: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'meta_ads', key: 'id' },
        onDelete: 'CASCADE',
      },
      spend: { type: Sequelize.DECIMAL(12, 2), allowNull: true },
      impressions: { type: Sequelize.BIGINT, allowNull: true },
      clicks: { type: Sequelize.BIGINT, allowNull: true },
      ctr: { type: Sequelize.DECIMAL(8, 4), allowNull: true },
      cpc: { type: Sequelize.DECIMAL(10, 4), allowNull: true },
      cpm: { type: Sequelize.DECIMAL(10, 4), allowNull: true },
      reach: { type: Sequelize.BIGINT, allowNull: true },
      frequency: { type: Sequelize.DECIMAL(6, 3), allowNull: true },
      conversions: { type: Sequelize.INTEGER, allowNull: true },
      revenue: { type: Sequelize.DECIMAL(14, 2), allowNull: true },
      date_start: { type: Sequelize.DATEONLY, allowNull: true },
      date_stop: { type: Sequelize.DATEONLY, allowNull: true },
      synced_at: { type: Sequelize.DATE, allowNull: false },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });
  },

  down: async (queryInterface) => {
    await queryInterface.dropTable('meta_ad_insights');
  },
};
