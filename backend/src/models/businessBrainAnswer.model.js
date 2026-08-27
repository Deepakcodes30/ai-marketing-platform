module.exports = (sequelize, DataTypes) => {
  const BusinessBrainAnswer = sequelize.define(
    'BusinessBrainAnswer',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      organizationId: { type: DataTypes.INTEGER, allowNull: false, field: 'organization_id' },
      questionKey: { type: DataTypes.STRING, allowNull: true, field: 'question_key' },
      question: { type: DataTypes.TEXT, allowNull: false },
      answer: { type: DataTypes.TEXT, allowNull: false },
    },
    {
      tableName: 'business_brain_answers',
      underscored: true,
      timestamps: true,
    }
  );

  return BusinessBrainAnswer;
};
