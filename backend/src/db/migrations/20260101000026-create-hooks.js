'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('hooks', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      organization_id: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'organizations', key: 'id' },
        onDelete: 'CASCADE',
      },
      topic: { type: Sequelize.STRING, allowNull: true },
      hook_type: {
        type: Sequelize.ENUM(
          'curiosity',
          'pain',
          'desire',
          'contrarian',
          'story',
          'problem',
          'benefit',
          'social_proof',
          'fear',
          'education'
        ),
        allowNull: false,
      },
      text: { type: Sequelize.TEXT, allowNull: false },
      pillar_name: { type: Sequelize.STRING, allowNull: true },
      source: {
        type: Sequelize.ENUM('manual', 'ai_generated'),
        allowNull: false,
        defaultValue: 'manual',
      },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });
  },

  down: async (queryInterface) => {
    await queryInterface.dropTable('hooks');
  },
};
