module.exports = (sequelize, DataTypes) => {
  const OptimizationAction = sequelize.define(
    'OptimizationAction',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      organizationId: { type: DataTypes.INTEGER, allowNull: false, field: 'organization_id' },
      platform: { type: DataTypes.ENUM('meta', 'google'), allowNull: false, defaultValue: 'meta' },
      anomalyId: { type: DataTypes.INTEGER, allowNull: true, field: 'anomaly_id' },
      actionType: {
        type: DataTypes.ENUM('pause_ad', 'increase_budget', 'decrease_budget', 'shift_budget', 'refresh_creative', 'launch_replacement'),
        allowNull: false,
        field: 'action_type',
      },
      status: { type: DataTypes.ENUM('proposed', 'approved', 'executed', 'rejected', 'failed'), allowNull: false, defaultValue: 'proposed' },
      targetType: { type: DataTypes.ENUM('meta_ad', 'meta_ad_set', 'google_ad', 'google_campaign'), allowNull: true, field: 'target_type' },
      targetId: { type: DataTypes.INTEGER, allowNull: true, field: 'target_id' },
      previousValue: { type: DataTypes.JSON, allowNull: true, field: 'previous_value' },
      newValue: { type: DataTypes.JSON, allowNull: true, field: 'new_value' },
      description: { type: DataTypes.TEXT, allowNull: false },
      executedAutonomously: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false, field: 'executed_autonomously' },
      approvedByUserId: { type: DataTypes.INTEGER, allowNull: true, field: 'approved_by_user_id' },
      errorMessage: { type: DataTypes.TEXT, allowNull: true, field: 'error_message' },
      executedAt: { type: DataTypes.DATE, allowNull: true, field: 'executed_at' },
    },
    { tableName: 'optimization_actions', underscored: true, timestamps: true }
  );
  return OptimizationAction;
};
