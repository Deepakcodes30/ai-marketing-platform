module.exports = (sequelize, DataTypes) => {
  const GoogleAdAccount = sequelize.define(
    'GoogleAdAccount',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      organizationId: { type: DataTypes.INTEGER, allowNull: false, field: 'organization_id' },
      googleCustomerId: { type: DataTypes.STRING, allowNull: false, field: 'google_customer_id' },
      name: { type: DataTypes.STRING, allowNull: true },
      currencyCode: { type: DataTypes.STRING, allowNull: true, field: 'currency_code' },
      timeZone: { type: DataTypes.STRING, allowNull: true, field: 'time_zone' },
      refreshToken: { type: DataTypes.TEXT, allowNull: false, field: 'refresh_token' },
      connectedByUserId: { type: DataTypes.INTEGER, allowNull: false, field: 'connected_by_user_id' },
      status: { type: DataTypes.ENUM('connected', 'revoked'), allowNull: false, defaultValue: 'connected' },
      lastSyncedAt: { type: DataTypes.DATE, allowNull: true, field: 'last_synced_at' },
    },
    {
      tableName: 'google_ad_accounts',
      underscored: true,
      timestamps: true,
      defaultScope: {
        attributes: { exclude: ['refreshToken'] },
      },
    }
  );
  return GoogleAdAccount;
};
