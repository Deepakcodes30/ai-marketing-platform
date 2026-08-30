'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('social_accounts', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      organization_id: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'organizations', key: 'id' },
        onDelete: 'CASCADE',
      },
      platform: { type: Sequelize.ENUM('facebook', 'instagram'), allowNull: false },
      platform_account_id: { type: Sequelize.STRING, allowNull: false },
      account_name: { type: Sequelize.STRING, allowNull: true },
      profile_picture_url: { type: Sequelize.STRING, allowNull: true },
      access_token: { type: Sequelize.TEXT, allowNull: false },
      token_expires_at: { type: Sequelize.DATE, allowNull: true },
      connected_by_user_id: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'users', key: 'id' },
        onDelete: 'CASCADE',
      },
      status: {
        type: Sequelize.ENUM('connected', 'expired', 'revoked'),
        allowNull: false,
        defaultValue: 'connected',
      },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });

    await queryInterface.addConstraint('social_accounts', {
      fields: ['organization_id', 'platform', 'platform_account_id'],
      type: 'unique',
      name: 'unique_social_account_per_org',
    });
  },

  down: async (queryInterface) => {
    await queryInterface.dropTable('social_accounts');
  },
};
