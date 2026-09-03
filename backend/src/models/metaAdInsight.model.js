module.exports = (sequelize, DataTypes) => {
  const MetaAdInsight = sequelize.define(
    'MetaAdInsight',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      adId: { type: DataTypes.INTEGER, allowNull: false, field: 'ad_id' },
      spend: { type: DataTypes.DECIMAL(12, 2), allowNull: true },
      impressions: { type: DataTypes.BIGINT, allowNull: true },
      clicks: { type: DataTypes.BIGINT, allowNull: true },
      ctr: { type: DataTypes.DECIMAL(8, 4), allowNull: true },
      cpc: { type: DataTypes.DECIMAL(10, 4), allowNull: true },
      cpm: { type: DataTypes.DECIMAL(10, 4), allowNull: true },
      reach: { type: DataTypes.BIGINT, allowNull: true },
      frequency: { type: DataTypes.DECIMAL(6, 3), allowNull: true },
      conversions: { type: DataTypes.INTEGER, allowNull: true },
      revenue: { type: DataTypes.DECIMAL(14, 2), allowNull: true },
      dateStart: { type: DataTypes.DATEONLY, allowNull: true, field: 'date_start' },
      dateStop: { type: DataTypes.DATEONLY, allowNull: true, field: 'date_stop' },
      syncedAt: { type: DataTypes.DATE, allowNull: false, field: 'synced_at' },
    },
    { tableName: 'meta_ad_insights', underscored: true, timestamps: true }
  );
  return MetaAdInsight;
};
