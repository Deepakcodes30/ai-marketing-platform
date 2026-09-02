module.exports = (sequelize, DataTypes) => {
  const PlanFeature = sequelize.define(
    'PlanFeature',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      planId: { type: DataTypes.INTEGER, allowNull: false, field: 'plan_id' },
      featureId: { type: DataTypes.INTEGER, allowNull: false, field: 'feature_id' },
    },
    {
      tableName: 'plan_features',
      underscored: true,
      timestamps: true,
    }
  );

  return PlanFeature;
};
