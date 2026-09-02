'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.addColumn('meta_campaign_insights', 'conversions', {
      type: Sequelize.INTEGER,
      allowNull: true,
    });
    await queryInterface.addColumn('meta_campaign_insights', 'revenue', {
      type: Sequelize.DECIMAL(14, 2),
      allowNull: true,
    });
  },

  down: async (queryInterface) => {
    await queryInterface.removeColumn('meta_campaign_insights', 'conversions');
    await queryInterface.removeColumn('meta_campaign_insights', 'revenue');
  },
};
