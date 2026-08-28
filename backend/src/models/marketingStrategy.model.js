module.exports = (sequelize, DataTypes) => {
  const MarketingStrategy = sequelize.define(
    'MarketingStrategy',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      organizationId: { type: DataTypes.INTEGER, allowNull: false, field: 'organization_id' },
      goal: { type: DataTypes.TEXT, allowNull: false },
      strategy: { type: DataTypes.JSON, allowNull: false },
    },
    {
      tableName: 'marketing_strategies',
      underscored: true,
      timestamps: true,
    }
  );

  return MarketingStrategy;
};
