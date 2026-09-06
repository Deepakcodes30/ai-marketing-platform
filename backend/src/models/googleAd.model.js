module.exports = (sequelize, DataTypes) => {
  const GoogleAd = sequelize.define(
    'GoogleAd',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      organizationId: { type: DataTypes.INTEGER, allowNull: false, field: 'organization_id' },
      adGroupId: { type: DataTypes.INTEGER, allowNull: false, field: 'ad_group_id' },
      googleAdId: { type: DataTypes.STRING, allowNull: false, field: 'google_ad_id' },
      name: { type: DataTypes.STRING, allowNull: true },
      status: { type: DataTypes.STRING, allowNull: true },
      headlines: { type: DataTypes.JSON, allowNull: true },
      descriptions: { type: DataTypes.JSON, allowNull: true },
      finalUrl: { type: DataTypes.TEXT, allowNull: true, field: 'final_url' },
      lastSyncedAt: { type: DataTypes.DATE, allowNull: true, field: 'last_synced_at' },
    },
    { tableName: 'google_ads', underscored: true, timestamps: true }
  );
  return GoogleAd;
};
