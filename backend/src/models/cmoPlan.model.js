module.exports = (sequelize, DataTypes) =>
  sequelize.define(
    'CmoPlan',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      organizationId: { type: DataTypes.INTEGER, allowNull: false, field: 'organization_id' },
      previousPlanId: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0, field: 'previous_plan_id' },
      fingerprint: { type: DataTypes.STRING(40), allowNull: false },
      businessBrainVersion: { type: DataTypes.INTEGER, allowNull: true, field: 'business_brain_version' },
      items: { type: DataTypes.JSON, allowNull: false },
      readiness: { type: DataTypes.JSON, allowNull: false },
      briefing: { type: DataTypes.TEXT, allowNull: false },
      briefingSource: { type: DataTypes.STRING(8), allowNull: false, field: 'briefing_source' },
      checkedAt: { type: DataTypes.DATE, allowNull: false, field: 'checked_at' },
    },
    { tableName: 'cmo_plans', underscored: true, timestamps: true }
  );
