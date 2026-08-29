'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('scripts', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      organization_id: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'organizations', key: 'id' },
        onDelete: 'CASCADE',
      },
      script_type: {
        type: Sequelize.ENUM(
          'reels',
          'tiktok',
          'shorts',
          'ugc',
          'founder_video',
          'product_demo',
          'educational',
          'testimonial'
        ),
        allowNull: false,
      },
      topic: { type: Sequelize.STRING, allowNull: true },
      hook: { type: Sequelize.TEXT, allowNull: true },
      scenes: { type: Sequelize.JSON, allowNull: true },
      cta: { type: Sequelize.STRING, allowNull: true },
      estimated_length: { type: Sequelize.STRING, allowNull: true },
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
    await queryInterface.dropTable('scripts');
  },
};
