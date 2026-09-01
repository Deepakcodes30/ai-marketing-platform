'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('social_account_snapshots', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      organization_id: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'organizations', key: 'id' },
        onDelete: 'CASCADE',
      },
      social_account_id: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'social_accounts', key: 'id' },
        onDelete: 'CASCADE',
      },
      follower_count: { type: Sequelize.INTEGER, allowNull: false },
      captured_at: { type: Sequelize.DATE, allowNull: false },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });
  },

  down: async (queryInterface) => {
    await queryInterface.dropTable('social_account_snapshots');
  },
};
