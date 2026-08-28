module.exports = (sequelize, DataTypes) => {
  const MarketingGoalCheckin = sequelize.define(
    'MarketingGoalCheckin',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      goalId: { type: DataTypes.INTEGER, allowNull: false, field: 'goal_id' },
      actualValue: { type: DataTypes.DECIMAL(14, 2), allowNull: false, field: 'actual_value' },
      note: { type: DataTypes.TEXT, allowNull: true },
      recordedAt: { type: DataTypes.DATEONLY, allowNull: false, field: 'recorded_at' },
    },
    {
      tableName: 'marketing_goal_checkins',
      underscored: true,
      timestamps: true,
    }
  );

  return MarketingGoalCheckin;
};
