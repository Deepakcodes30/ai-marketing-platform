'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('brand_voice_profiles', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      organization_id: {
        type: Sequelize.INTEGER,
        allowNull: false,
        unique: true,
        references: { model: 'organizations', key: 'id' },
        onDelete: 'CASCADE',
      },
      words_to_use: { type: Sequelize.JSON, allowNull: true },
      words_to_avoid: { type: Sequelize.JSON, allowNull: true },
      sentence_style: { type: Sequelize.TEXT, allowNull: true },
      emotional_tone: { type: Sequelize.TEXT, allowNull: true },
      formatting_rules: { type: Sequelize.JSON, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });
  },

  down: async (queryInterface) => {
    await queryInterface.dropTable('brand_voice_profiles');
  },
};
