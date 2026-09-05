'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('weekly_reports', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      organization_id: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'organizations', key: 'id' },
        onDelete: 'CASCADE',
      },
      period_start: { type: Sequelize.DATEONLY, allowNull: false },
      period_end: { type: Sequelize.DATEONLY, allowNull: false },
      what_happened: { type: Sequelize.TEXT, allowNull: true },
      why: { type: Sequelize.TEXT, allowNull: true },
      what_we_learned: { type: Sequelize.TEXT, allowNull: true },
      what_to_do_next: { type: Sequelize.TEXT, allowNull: true },
      supporting_data: { type: Sequelize.JSON, allowNull: true },
      created_by_user_id: { type: Sequelize.INTEGER, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });

    const now = new Date();
    await queryInterface.bulkInsert('features', [
      { key: 'ai_weekly_report', name: 'AI Weekly Report', category: 'Analytics', description: null, created_at: now, updated_at: now },
    ]);
  },

  down: async (queryInterface) => {
    await queryInterface.bulkDelete('features', { key: 'ai_weekly_report' });
    await queryInterface.dropTable('weekly_reports');
  },
};
