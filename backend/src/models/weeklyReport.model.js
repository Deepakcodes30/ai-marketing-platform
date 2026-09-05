module.exports = (sequelize, DataTypes) => {
  const WeeklyReport = sequelize.define(
    'WeeklyReport',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      organizationId: { type: DataTypes.INTEGER, allowNull: false, field: 'organization_id' },
      periodStart: { type: DataTypes.DATEONLY, allowNull: false, field: 'period_start' },
      periodEnd: { type: DataTypes.DATEONLY, allowNull: false, field: 'period_end' },
      whatHappened: { type: DataTypes.TEXT, allowNull: true, field: 'what_happened' },
      why: { type: DataTypes.TEXT, allowNull: true },
      whatWeLearned: { type: DataTypes.TEXT, allowNull: true, field: 'what_we_learned' },
      whatToDoNext: { type: DataTypes.TEXT, allowNull: true, field: 'what_to_do_next' },
      supportingData: { type: DataTypes.JSON, allowNull: true, field: 'supporting_data' },
      createdByUserId: { type: DataTypes.INTEGER, allowNull: true, field: 'created_by_user_id' },
    },
    { tableName: 'weekly_reports', underscored: true, timestamps: true }
  );
  return WeeklyReport;
};
