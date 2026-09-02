module.exports = (sequelize, DataTypes) => {
  const MetaAd = sequelize.define(
    'MetaAd',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      organizationId: { type: DataTypes.INTEGER, allowNull: false, field: 'organization_id' },
      adSetId: { type: DataTypes.INTEGER, allowNull: false, field: 'ad_set_id' },
      metaAdId: { type: DataTypes.STRING, allowNull: false, field: 'meta_ad_id' },
      name: { type: DataTypes.STRING, allowNull: true },
      status: { type: DataTypes.STRING, allowNull: true },
      creativeId: { type: DataTypes.INTEGER, allowNull: true, field: 'creative_id' },
      lastSyncedAt: { type: DataTypes.DATE, allowNull: true, field: 'last_synced_at' },
    },
    { tableName: 'meta_ads', underscored: true, timestamps: true }
  );
  return MetaAd;
};
