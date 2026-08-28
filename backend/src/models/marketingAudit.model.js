module.exports = (sequelize, DataTypes) => {
  const MarketingAudit = sequelize.define(
    'MarketingAudit',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      organizationId: { type: DataTypes.INTEGER, allowNull: false, field: 'organization_id' },
      overallScore: { type: DataTypes.INTEGER, allowNull: true, field: 'overall_score' },
      categoriesScored: { type: DataTypes.INTEGER, allowNull: false, field: 'categories_scored' },
      dimensions: { type: DataTypes.JSON, allowNull: false },
    },
    {
      tableName: 'marketing_audits',
      underscored: true,
      timestamps: true,
    }
  );

  return MarketingAudit;
};
