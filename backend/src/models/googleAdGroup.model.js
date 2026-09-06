module.exports = (sequelize, DataTypes) => {
  const GoogleAdGroup = sequelize.define(
    'GoogleAdGroup',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      organizationId: { type: DataTypes.INTEGER, allowNull: false, field: 'organization_id' },
      campaignId: { type: DataTypes.INTEGER, allowNull: false, field: 'campaign_id' },
      googleAdGroupId: { type: DataTypes.STRING, allowNull: false, field: 'google_ad_group_id' },
      name: { type: DataTypes.STRING, allowNull: true },
      status: { type: DataTypes.STRING, allowNull: true },
      lastSyncedAt: { type: DataTypes.DATE, allowNull: true, field: 'last_synced_at' },
    },
    { tableName: 'google_ad_groups', underscored: true, timestamps: true }
  );
  return GoogleAdGroup;
};
