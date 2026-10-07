module.exports = (sequelize, DataTypes) =>
  sequelize.define(
    'ActionOutcome',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      organizationId: { type: DataTypes.INTEGER, allowNull: false, field: 'organization_id' },
      actionId: { type: DataTypes.INTEGER, allowNull: false, field: 'action_id' },
      platform: { type: DataTypes.STRING(10), allowNull: false },
      verdict: { type: DataTypes.STRING(16), allowNull: false },
      metric: { type: DataTypes.STRING(12), allowNull: true },
      z: { type: DataTypes.DECIMAL(8, 2), allowNull: true },
      detail: { type: DataTypes.JSON, allowNull: false },
      measuredAt: { type: DataTypes.DATE, allowNull: false, field: 'measured_at' },
    },
    { tableName: 'action_outcomes', underscored: true, timestamps: true }
  );
