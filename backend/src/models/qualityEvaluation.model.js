module.exports = (sequelize, DataTypes) => {
  const QualityEvaluation = sequelize.define(
    'QualityEvaluation',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      organizationId: { type: DataTypes.INTEGER, allowNull: false, field: 'organization_id' },
      subjectType: { type: DataTypes.STRING, allowNull: false, field: 'subject_type' },
      subjectId: { type: DataTypes.INTEGER, allowNull: true, field: 'subject_id' },
      kind: { type: DataTypes.ENUM('content', 'creative'), allowNull: false },
      overall: { type: DataTypes.DECIMAL(3, 1), allowNull: false, get() { const v = this.getDataValue('overall'); return v === null ? v : Number(v); } },
      verdict: { type: DataTypes.STRING, allowNull: false },
      rounds: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
      metrics: { type: DataTypes.JSON, allowNull: false },
      history: { type: DataTypes.JSON, allowNull: true },
      rubricVersion: { type: DataTypes.STRING(40), allowNull: true, field: 'rubric_version' },
      judgeModel: { type: DataTypes.STRING(100), allowNull: true, field: 'judge_model' },
    },
    { tableName: 'quality_evaluations', underscored: true, timestamps: true }
  );
  return QualityEvaluation;
};
