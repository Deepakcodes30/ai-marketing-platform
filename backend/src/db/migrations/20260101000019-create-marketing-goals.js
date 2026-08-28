'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('marketing_goals', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      organization_id: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'organizations', key: 'id' },
        onDelete: 'CASCADE',
      },
      metric: {
        type: Sequelize.ENUM(
          'revenue',
          'customers',
          'leads',
          'roas',
          'cac',
          'website_traffic',
          'social_growth',
          'engagement'
        ),
        allowNull: false,
      },
      target_value: { type: Sequelize.DECIMAL(14, 2), allowNull: false },
      start_date: { type: Sequelize.DATEONLY, allowNull: true },
      target_date: { type: Sequelize.DATEONLY, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });
  },

  down: async (queryInterface) => {
    await queryInterface.dropTable('marketing_goals');
  },
};
