module.exports = (sequelize, DataTypes) => {
  const SocialAccount = sequelize.define(
    'SocialAccount',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      organizationId: { type: DataTypes.INTEGER, allowNull: false, field: 'organization_id' },
      // Open-ended on purpose: 'facebook', 'instagram', and later 'tiktok', 'linkedin', 'youtube'. The list of platforms the app can
      // actually act on lives in services/social/platforms.
      platform: { type: DataTypes.STRING(30), allowNull: false },
      platformAccountId: { type: DataTypes.STRING, allowNull: false, field: 'platform_account_id' },
      accountName: { type: DataTypes.STRING, allowNull: true, field: 'account_name' },
      profilePictureUrl: { type: DataTypes.TEXT, allowNull: true, field: 'profile_picture_url' },
      // Encrypted (see utils/tokenEncryption.util.js) - never stored or
      // returned as plaintext.
      accessToken: { type: DataTypes.TEXT, allowNull: false, field: 'access_token' },
      // Only for platforms whose login comes with a refresh token. Encrypted like accessToken.
      refreshToken: { type: DataTypes.TEXT, allowNull: true, field: 'refresh_token' },
      // 'facebook_login' (through a Facebook Page) or 'instagram_login' (Instagram connected directly). Decides the API host.
      connectionMethod: { type: DataTypes.STRING(30), allowNull: false, defaultValue: 'facebook_login', field: 'connection_method' },
      metadata: { type: DataTypes.JSON, allowNull: true },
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
        attributes: { exclude: ['accessToken', 'refreshToken'] },
      },
    }
  );

  return SocialAccount;
};
