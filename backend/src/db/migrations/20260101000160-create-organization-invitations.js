'use strict';

// Team invitations: a person with the right role invites an email address to a business with a role (admin, editor or viewer). The emailed link carries a token; only its hash is stored.
//  - status: 'pending' | 'accepted' | 'revoked'. An invitation past expires_at is treated as expired when it is read; the row is kept.
//  - One pending invitation per business and address (re-inviting the same address changes the role and sends a new link).
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('organization_invitations', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      organization_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'organizations', key: 'id' }, onDelete: 'CASCADE' },
      email: { type: Sequelize.STRING(254), allowNull: false },
      role: { type: Sequelize.ENUM('admin', 'editor', 'viewer'), allowNull: false },
      token_hash: { type: Sequelize.STRING(64), allowNull: false },
      status: { type: Sequelize.ENUM('pending', 'accepted', 'revoked'), allowNull: false, defaultValue: 'pending' },
      invited_by: { type: Sequelize.INTEGER, allowNull: true, references: { model: 'users', key: 'id' }, onDelete: 'SET NULL' },
      accepted_by: { type: Sequelize.INTEGER, allowNull: true, references: { model: 'users', key: 'id' }, onDelete: 'SET NULL' },
      expires_at: { type: Sequelize.DATE, allowNull: false },
      accepted_at: { type: Sequelize.DATE, allowNull: true },
      last_sent_at: { type: Sequelize.DATE, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
    });
    await queryInterface.addIndex('organization_invitations', ['token_hash'], { unique: true, name: 'organization_invitations_token_hash' });
    await queryInterface.addIndex('organization_invitations', ['organization_id', 'status'], { name: 'organization_invitations_org_status' });
    await queryInterface.addIndex('organization_invitations', ['email'], { name: 'organization_invitations_email' });
  },
  down: async (queryInterface) => {
    await queryInterface.dropTable('organization_invitations');
  },
};
