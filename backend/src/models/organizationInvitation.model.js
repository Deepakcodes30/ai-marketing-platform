module.exports = (sequelize, DataTypes) => {
  const OrganizationInvitation = sequelize.define(
    'OrganizationInvitation',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      organizationId: { type: DataTypes.INTEGER, allowNull: false, field: 'organization_id' },
      email: { type: DataTypes.STRING(254), allowNull: false },
      role: { type: DataTypes.ENUM('admin', 'editor', 'viewer'), allowNull: false },
      tokenHash: { type: DataTypes.STRING(64), allowNull: false, field: 'token_hash' },
      status: { type: DataTypes.ENUM('pending', 'accepted', 'revoked'), allowNull: false, defaultValue: 'pending' },
      invitedBy: { type: DataTypes.INTEGER, allowNull: true, field: 'invited_by' },
      acceptedBy: { type: DataTypes.INTEGER, allowNull: true, field: 'accepted_by' },
      expiresAt: { type: DataTypes.DATE, allowNull: false, field: 'expires_at' },
      acceptedAt: { type: DataTypes.DATE, allowNull: true, field: 'accepted_at' },
      lastSentAt: { type: DataTypes.DATE, allowNull: true, field: 'last_sent_at' },
    },
    {
      tableName: 'organization_invitations',
      underscored: true,
      timestamps: true,
      // The token hash is a credential: it is never sent to a client.
      defaultScope: { attributes: { exclude: ['tokenHash'] } },
      scopes: { withSecrets: {} },
    }
  );
  return OrganizationInvitation;
};
