module.exports = (sequelize, DataTypes) =>
  sequelize.define(
    'LearningApplication',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      organizationId: { type: DataTypes.INTEGER, allowNull: false, field: 'organization_id' },
      learningId: { type: DataTypes.INTEGER, allowNull: false, field: 'learning_id' },
      platform: { type: DataTypes.STRING(10), allowNull: false },
      targetType: { type: DataTypes.STRING(32), allowNull: false, field: 'target_type' },
      targetId: { type: DataTypes.INTEGER, allowNull: false, field: 'target_id' },
      mode: { type: DataTypes.STRING(12), allowNull: false },
      statusAtTime: { type: DataTypes.STRING(14), allowNull: false, field: 'status_at_time' },
    },
    { tableName: 'learning_applications', underscored: true, timestamps: true }
  );
