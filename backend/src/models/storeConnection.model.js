module.exports = (sequelize, DataTypes) => {
  const StoreConnection = sequelize.define(
    'StoreConnection',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      organizationId: { type: DataTypes.INTEGER, allowNull: false, field: 'organization_id' },
      provider: { type: DataTypes.STRING, allowNull: false },
      shopDomain: { type: DataTypes.STRING, allowNull: false, field: 'shop_domain' },
      shopName: { type: DataTypes.STRING, allowNull: true, field: 'shop_name' },
      accessToken: { type: DataTypes.TEXT, allowNull: false, field: 'access_token' },
      refreshToken: { type: DataTypes.TEXT, allowNull: true, field: 'refresh_token' },
      tokenExpiresAt: { type: DataTypes.DATE, allowNull: true, field: 'token_expires_at' },
      scopes: { type: DataTypes.TEXT, allowNull: true },
      status: { type: DataTypes.ENUM('connected', 'revoked'), allowNull: false, defaultValue: 'connected' },
      sendToMeta: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false, field: 'send_to_meta' },
      connectedByUserId: { type: DataTypes.INTEGER, allowNull: false, field: 'connected_by_user_id' },
      sendToGoogle: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false, field: 'send_to_google' },
      // who turned reporting on for each platform, and when (reporting starts OFF; turning it on follows reading what is sent)
      metaConsentAt: { type: DataTypes.DATE, allowNull: true, field: 'meta_consent_at' },
      metaConsentByUserId: { type: DataTypes.INTEGER, allowNull: true, field: 'meta_consent_by_user_id' },
      googleConsentAt: { type: DataTypes.DATE, allowNull: true, field: 'google_consent_at' },
      googleConsentByUserId: { type: DataTypes.INTEGER, allowNull: true, field: 'google_consent_by_user_id' },
      googleAdAccountId: { type: DataTypes.INTEGER, allowNull: true, field: 'google_ad_account_id' },
      googleConversionAction: { type: DataTypes.STRING, allowNull: true, field: 'google_conversion_action' },
      googleActionName: { type: DataTypes.STRING, allowNull: true, field: 'google_action_name' },
      googleActionPrimary: { type: DataTypes.BOOLEAN, allowNull: true, field: 'google_action_primary' },
      // where this store's purchases go on Meta: one ad account and one Pixel of it, chosen by the owner (never inferred)
      metaAdAccountId: { type: DataTypes.INTEGER, allowNull: true, field: 'meta_ad_account_id' },
      metaPixelId: { type: DataTypes.STRING(64), allowNull: true, field: 'meta_pixel_id' },
      metaPixelName: { type: DataTypes.STRING, allowNull: true, field: 'meta_pixel_name' },
      lastOrderAt: { type: DataTypes.DATE, allowNull: true, field: 'last_order_at' },
      lastError: { type: DataTypes.STRING, allowNull: true, field: 'last_error' },
    },
    {
      tableName: 'store_connections',
      underscored: true,
      timestamps: true,
      // the store's tokens never leave through a generic query; code that needs them asks with unscoped()
      defaultScope: { attributes: { exclude: ['accessToken', 'refreshToken'] } },
    }
  );
  return StoreConnection;
};
