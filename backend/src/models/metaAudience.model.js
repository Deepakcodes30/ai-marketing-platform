module.exports = (sequelize, DataTypes) => {
  const MetaAudience = sequelize.define(
    'MetaAudience',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      organizationId: { type: DataTypes.INTEGER, allowNull: false, field: 'organization_id' },
      adAccountId: { type: DataTypes.INTEGER, allowNull: false, field: 'ad_account_id' },
      metaAudienceId: { type: DataTypes.STRING, allowNull: false, field: 'meta_audience_id' },
      name: { type: DataTypes.STRING, allowNull: true },
      subtype: { type: DataTypes.STRING, allowNull: true },
      approximateCount: { type: DataTypes.INTEGER, allowNull: true, field: 'approximate_count' },
    },
    { tableName: 'meta_audiences', underscored: true, timestamps: true }
  );
  return MetaAudience;
};
