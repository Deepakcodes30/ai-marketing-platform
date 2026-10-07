module.exports = (sequelize, DataTypes) =>
  sequelize.define(
    'AiDecisionRecord',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      organizationId: { type: DataTypes.INTEGER, allowNull: false, field: 'organization_id' },
      platform: { type: DataTypes.STRING(10), allowNull: false },
      subjectType: { type: DataTypes.STRING(32), allowNull: false, field: 'subject_type' },
      subjectId: { type: DataTypes.INTEGER, allowNull: false, field: 'subject_id' },
      businessBrainVersion: { type: DataTypes.INTEGER, allowNull: true, field: 'business_brain_version' },
      creativeDnaReportId: { type: DataTypes.INTEGER, allowNull: true, field: 'creative_dna_report_id' },
      creativeDnaVersion: { type: DataTypes.INTEGER, allowNull: true, field: 'creative_dna_version' },
      strategyId: { type: DataTypes.INTEGER, allowNull: true, field: 'strategy_id' },
      strategyVersion: { type: DataTypes.INTEGER, allowNull: true, field: 'strategy_version' },
      confidenceLevel: { type: DataTypes.STRING(8), allowNull: false, field: 'confidence_level' },
      record: { type: DataTypes.JSON, allowNull: false },
      createdByUserId: { type: DataTypes.INTEGER, allowNull: true, field: 'created_by_user_id' },
    },
    { tableName: 'ai_decision_records', underscored: true, timestamps: true }
  );
