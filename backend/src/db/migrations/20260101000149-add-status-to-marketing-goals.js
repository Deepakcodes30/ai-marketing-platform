'use strict';

// A goal had only a target date, so an old or finished goal was still presented to the AI as an "active" target. It now has a status the person
// controls. Every existing goal starts as 'active' (nothing is changed or hidden by this migration); whether a goal's dates have passed is worked out
// from the dates when it is read, not stored.
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.addColumn('marketing_goals', 'status', {
      type: Sequelize.ENUM('active', 'paused', 'completed', 'archived'),
      allowNull: false,
      defaultValue: 'active',
    });
    await queryInterface.addIndex('marketing_goals', ['organization_id', 'status'], { name: 'ix_marketing_goals_org_status' });
  },
  down: async (queryInterface) => {
    await queryInterface.removeIndex('marketing_goals', 'ix_marketing_goals_org_status');
    await queryInterface.removeColumn('marketing_goals', 'status');
  },
};
