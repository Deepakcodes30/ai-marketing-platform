module.exports = (sequelize, DataTypes) => {
  const OptimizationSetting = sequelize.define(
    'OptimizationSetting',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      organizationId: { type: DataTypes.INTEGER, allowNull: false, field: 'organization_id' },
      actionType: {
        type: DataTypes.ENUM('pause_ad', 'increase_budget', 'decrease_budget', 'shift_budget', 'refresh_creative', 'launch_replacement'),
        allowNull: false,
        field: 'action_type',
      },
      approvalLevel: {
        type: DataTypes.ENUM('manual', 'ai_recommends', 'ai_executes'),
        allowNull: false,
        defaultValue: 'manual',
        field: 'approval_level',
      },
    },
    { tableName: 'optimization_settings', underscored: true, timestamps: true }
  );
  return OptimizationSetting;
};
