'use strict';

// The AI CMO's plans (migration 118). A plan is the prioritized "what matters next" across strategy, creative, media and experiments. A new row is saved only when the plan
// actually changes (same fingerprint = same plan, only checked_at moves), so the history shows decisions, not daily noise.
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('cmo_plans', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      organization_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'organizations', key: 'id' }, onDelete: 'CASCADE' },
      fingerprint: { type: Sequelize.STRING(40), allowNull: false },
      business_brain_version: { type: Sequelize.INTEGER, allowNull: true },
      items: { type: Sequelize.JSON, allowNull: false },
      readiness: { type: Sequelize.JSON, allowNull: false },
      briefing: { type: Sequelize.TEXT, allowNull: false },
      briefing_source: { type: Sequelize.STRING(8), allowNull: false },
      checked_at: { type: Sequelize.DATE, allowNull: false },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });
    await queryInterface.addIndex('cmo_plans', ['organization_id', 'id'], { name: 'idx_cmo_plans_org' });
  },
  down: async (queryInterface) => {
    await queryInterface.dropTable('cmo_plans');
  },
};
