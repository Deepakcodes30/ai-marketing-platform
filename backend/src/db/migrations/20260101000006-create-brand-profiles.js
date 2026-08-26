'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('brand_profiles', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      organization_id: {
        type: Sequelize.INTEGER,
        allowNull: false,
        unique: true,
        references: { model: 'organizations', key: 'id' },
        onDelete: 'CASCADE',
      },
      name: { type: Sequelize.STRING, allowNull: true },
      logo_url: { type: Sequelize.STRING, allowNull: true },
      website: { type: Sequelize.STRING, allowNull: true },
      description: { type: Sequelize.TEXT, allowNull: true },
      mission: { type: Sequelize.TEXT, allowNull: true },
      vision: { type: Sequelize.TEXT, allowNull: true },
      values: { type: Sequelize.JSON, allowNull: true },
      tone_of_voice: { type: Sequelize.JSON, allowNull: true },
      tone_notes: { type: Sequelize.TEXT, allowNull: true },
      target_customer: { type: Sequelize.TEXT, allowNull: true },
      positioning: { type: Sequelize.TEXT, allowNull: true },
      usp: { type: Sequelize.TEXT, allowNull: true },
      products: { type: Sequelize.TEXT, allowNull: true },
      pricing: { type: Sequelize.TEXT, allowNull: true },
      competitors: { type: Sequelize.TEXT, allowNull: true },
      brand_colors: { type: Sequelize.JSON, allowNull: true },
      heading_font: { type: Sequelize.STRING, allowNull: true },
      body_font: { type: Sequelize.STRING, allowNull: true },
      visual_style: { type: Sequelize.STRING, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });
  },

  down: async (queryInterface) => {
    await queryInterface.dropTable('brand_profiles');
  },
};
