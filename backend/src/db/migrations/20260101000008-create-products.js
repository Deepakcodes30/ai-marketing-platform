'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('products', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      organization_id: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'organizations', key: 'id' },
        onDelete: 'CASCADE',
      },
      name: { type: Sequelize.STRING, allowNull: false },
      description: { type: Sequelize.TEXT, allowNull: true },
      price: { type: Sequelize.DECIMAL(10, 2), allowNull: true },
      cost: { type: Sequelize.DECIMAL(10, 2), allowNull: true },
      category: { type: Sequelize.STRING, allowNull: true },
      images: { type: Sequelize.JSON, allowNull: true },
      features: { type: Sequelize.JSON, allowNull: true },
      benefits: { type: Sequelize.JSON, allowNull: true },
      usp: { type: Sequelize.TEXT, allowNull: true },
      target_audience: { type: Sequelize.TEXT, allowNull: true },
      inventory: { type: Sequelize.INTEGER, allowNull: true },
      url: { type: Sequelize.STRING, allowNull: true },
      source: {
        type: Sequelize.ENUM('manual', 'website_import'),
        allowNull: false,
        defaultValue: 'manual',
      },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });
  },

  down: async (queryInterface) => {
    await queryInterface.dropTable('products');
  },
};
