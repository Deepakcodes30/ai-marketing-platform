'use strict';

// What happened after an optimization action ran: the campaign's 7 days after vs its 7 days before, adjusted by how the account's other campaigns moved over the same days.
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('action_outcomes', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      organization_id: { type: Sequelize.INTEGER, allowNull: false },
      action_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'optimization_actions', key: 'id' }, onDelete: 'CASCADE' },
      platform: { type: Sequelize.STRING(10), allowNull: false },
      verdict: { type: Sequelize.STRING(16), allowNull: false },
      metric: { type: Sequelize.STRING(12), allowNull: true },
      z: { type: Sequelize.DECIMAL(8, 2), allowNull: true },
      detail: { type: Sequelize.JSON, allowNull: false },
      measured_at: { type: Sequelize.DATE, allowNull: false },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });
    await queryInterface.addIndex('action_outcomes', ['action_id'], { unique: true, name: 'uq_action_outcomes_action' });
    await queryInterface.addIndex('action_outcomes', ['organization_id', 'verdict'], { name: 'ix_action_outcomes_org' });
  },
  down: async (queryInterface) => queryInterface.dropTable('action_outcomes'),
};
