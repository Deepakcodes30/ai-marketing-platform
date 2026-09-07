'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.addColumn('campaign_anomalies', 'platform', {
      type: Sequelize.ENUM('meta', 'google'),
      allowNull: false,
      defaultValue: 'meta',
    });
    await queryInterface.changeColumn('campaign_anomalies', 'campaign_id', {
      type: Sequelize.INTEGER,
      allowNull: true,
    });
    await queryInterface.addColumn('campaign_anomalies', 'google_campaign_id', {
      type: Sequelize.INTEGER,
      allowNull: true,
      references: { model: 'google_campaigns', key: 'id' },
      onDelete: 'CASCADE',
    });
    await queryInterface.addColumn('campaign_anomalies', 'target_google_ad_id', {
      type: Sequelize.INTEGER,
      allowNull: true,
      references: { model: 'google_ads', key: 'id' },
      onDelete: 'SET NULL',
    });

    await queryInterface.addColumn('optimization_actions', 'platform', {
      type: Sequelize.ENUM('meta', 'google'),
      allowNull: false,
      defaultValue: 'meta',
    });
    await queryInterface.changeColumn('optimization_actions', 'target_type', {
      type: Sequelize.ENUM('meta_ad', 'meta_ad_set', 'google_ad', 'google_campaign'),
      allowNull: true,
    });
  },

  down: async (queryInterface, Sequelize) => {
    await queryInterface.changeColumn('optimization_actions', 'target_type', {
      type: Sequelize.ENUM('meta_ad', 'meta_ad_set'),
      allowNull: true,
    });
    await queryInterface.removeColumn('optimization_actions', 'platform');

    await queryInterface.removeColumn('campaign_anomalies', 'target_google_ad_id');
    await queryInterface.removeColumn('campaign_anomalies', 'google_campaign_id');
    await queryInterface.changeColumn('campaign_anomalies', 'campaign_id', {
      type: Sequelize.INTEGER,
      allowNull: false,
    });
    await queryInterface.removeColumn('campaign_anomalies', 'platform');
  },
};
