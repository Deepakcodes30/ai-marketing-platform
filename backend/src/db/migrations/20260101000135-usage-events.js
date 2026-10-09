'use strict';

// What people actually use, so old pages are only retired on evidence (UX consolidation, Step 25). One row per page visit or action outcome, per workspace.
// No page content, no query strings and no personal text is stored: only a route pattern or an action name, ok/error, who (user id) and when.
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('usage_events', {
      id: { type: Sequelize.BIGINT, primaryKey: true, autoIncrement: true },
      organization_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'organizations', key: 'id' }, onDelete: 'CASCADE' },
      user_id: { type: Sequelize.INTEGER, allowNull: true, references: { model: 'users', key: 'id' }, onDelete: 'SET NULL' },
      kind: { type: Sequelize.STRING(10), allowNull: false },
      name: { type: Sequelize.STRING(120), allowNull: false },
      status: { type: Sequelize.STRING(8), allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false },
    });
    await queryInterface.addIndex('usage_events', ['organization_id', 'kind', 'name', 'created_at'], { name: 'idx_usage_events_org_kind_name' });
    await queryInterface.addIndex('usage_events', ['organization_id', 'created_at'], { name: 'idx_usage_events_org_time' });
  },
  down: async (queryInterface) => {
    await queryInterface.dropTable('usage_events');
  },
};
