module.exports = (sequelize, DataTypes) => {
  const MarketingHealthScore = sequelize.define(
    'MarketingHealthScore',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      organizationId: { type: DataTypes.INTEGER, allowNull: false, field: 'organization_id' },
      overallScore: { type: DataTypes.INTEGER, allowNull: false, field: 'overall_score' },
      contentScore: { type: DataTypes.INTEGER, allowNull: true, field: 'content_score' },
      adsScore: { type: DataTypes.INTEGER, allowNull: true, field: 'ads_score' },
      conversionScore: { type: DataTypes.INTEGER, allowNull: true, field: 'conversion_score' },
      retentionScore: { type: DataTypes.INTEGER, allowNull: true, field: 'retention_score' },
      brandScore: { type: DataTypes.INTEGER, allowNull: true, field: 'brand_score' },
      customerAcquisitionScore: { type: DataTypes.INTEGER, allowNull: true, field: 'customer_acquisition_score' },
      supportingData: { type: DataTypes.JSON, allowNull: true, field: 'supporting_data' },
    },
    { tableName: 'marketing_health_scores', underscored: true, timestamps: true }
  );
  return MarketingHealthScore;
};
