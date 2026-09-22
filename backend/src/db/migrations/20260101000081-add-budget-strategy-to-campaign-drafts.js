'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.addColumn('campaign_drafts', 'budget_strategy', {
      type: Sequelize.STRING,
      allowNull: false,
      defaultValue: 'ABO',
    });
  },

  down: async (queryInterface) => {
    await queryInterface.removeColumn('campaign_drafts', 'budget_strategy');
  },
};
