module.exports = (sequelize, DataTypes) => {
  const SocialAccount = sequelize.define(
    'SocialAccount',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      organizationId: { type: DataTypes.INTEGER, allowNull: false, field: 'organization_id' },
      platform: { type: DataTypes.ENUM('facebook', 'instagram'), allowNull: false },
      platformAccountId: { type: DataTypes.STRING, allowNull: false, field: 'platform_account_id' },
      accountName: { type: DataTypes.STRING, allowNull: true, field: 'account_name' },
      profilePictureUrl: { type: DataTypes.TEXT, allowNull: true, field: 'profile_picture_url' },
      // Encrypted (see utils/tokenEncryption.util.js) - never stored or
      // returned as plaintext.
      accessToken: { type: DataTypes.TEXT, allowNull: false, field: 'access_token' },
      tokenExpiresAt: { type: DataTypes.DATE, allowNull: true, field: 'token_expires_at' },
      connectedByUserId: { type: DataTypes.INTEGER, allowNull: false, field: 'connected_by_user_id' },
      status: {
        type: DataTypes.ENUM('connected', 'paused', 'expired', 'revoked'),
        allowNull: false,
        defaultValue: 'connected',
      },
    },
    {
      tableName: 'social_accounts',
      underscored: true,
      timestamps: true,
      defaultScope: {
        // Never accidentally leak the encrypted token blob to a generic
        // findAll()/findOne() caller - callers needing it must ask for it
        // explicitly via unscoped() or attributes: { include: [...] }.
        attributes: { exclude: ['accessToken'] },
      },
    }
  );

  return SocialAccount;
};
