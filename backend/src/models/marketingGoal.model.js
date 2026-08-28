module.exports = (sequelize, DataTypes) => {
  const MarketingGoal = sequelize.define(
    'MarketingGoal',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      organizationId: { type: DataTypes.INTEGER, allowNull: false, field: 'organization_id' },
      metric: {
        type: DataTypes.ENUM(
          'revenue',
          'customers',
          'leads',
          'roas',
          'cac',
          'website_traffic',
          'social_growth',
          'engagement'
        ),
        allowNull: false,
      },
      targetValue: { type: DataTypes.DECIMAL(14, 2), allowNull: false, field: 'target_value' },
      startDate: { type: DataTypes.DATEONLY, allowNull: true, field: 'start_date' },
      targetDate: { type: DataTypes.DATEONLY, allowNull: true, field: 'target_date' },
    },
    {
      tableName: 'marketing_goals',
      underscored: true,
      timestamps: true,
    }
  );

  return MarketingGoal;
};
