// One row per campaign draft: the exact set of learnings it was given and whether that record has been written out. See migration 136.
module.exports = (sequelize, DataTypes) =>
  sequelize.define(
    'LearningProvenance',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      organizationId: { type: DataTypes.INTEGER, allowNull: false, field: 'organization_id' },
      platform: { type: DataTypes.STRING(10), allowNull: false },
      targetType: { type: DataTypes.STRING(32), allowNull: false, field: 'target_type' },
      targetId: { type: DataTypes.INTEGER, allowNull: false, field: 'target_id' },
      status: { type: DataTypes.STRING(12), allowNull: false },
      selections: { type: DataTypes.JSON, allowNull: false },
      expectedCount: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0, field: 'expected_count' },
      recordedCount: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0, field: 'recorded_count' },
      attempts: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
      lastError: { type: DataTypes.STRING(500), allowNull: true, field: 'last_error' },
      lastAttemptAt: { type: DataTypes.DATE, allowNull: true, field: 'last_attempt_at' },
      recordedAt: { type: DataTypes.DATE, allowNull: true, field: 'recorded_at' },
    },
    { tableName: 'learning_provenance', underscored: true, timestamps: true }
  );
