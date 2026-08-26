'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('users', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      name: { type: Sequelize.STRING, allowNull: false },
      email: { type: Sequelize.STRING, allowNull: false, unique: true },
      password_hash: { type: Sequelize.STRING, allowNull: true },
      auth_provider: {
        type: Sequelize.ENUM('local', 'google', 'apple', 'microsoft'),
        allowNull: false,
        defaultValue: 'local',
      },
      is_email_verified: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false },
      email_verification_token_hash: { type: Sequelize.STRING, allowNull: true },
      email_verification_expires_at: { type: Sequelize.DATE, allowNull: true },
      password_reset_token_hash: { type: Sequelize.STRING, allowNull: true },
      password_reset_expires_at: { type: Sequelize.DATE, allowNull: true },
      last_login_at: { type: Sequelize.DATE, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });
  },

  down: async (queryInterface) => {
    await queryInterface.dropTable('users');
  },
};
