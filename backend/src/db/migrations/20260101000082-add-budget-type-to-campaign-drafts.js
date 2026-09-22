'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.addColumn('campaign_drafts', 'budget_type', {
      type: Sequelize.STRING,
      allowNull: false,
      defaultValue: 'DAILY',
    });
  },

  down: async (queryInterface) => {
    await queryInterface.removeColumn('campaign_drafts', 'budget_type');
  },
};
