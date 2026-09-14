module.exports = (sequelize, DataTypes) => {
  const CalendarEntry = sequelize.define(
    'CalendarEntry',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      organizationId: { type: DataTypes.INTEGER, allowNull: false, field: 'organization_id' },
      scheduledDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'scheduled_date' },
      pillarName: { type: DataTypes.STRING, allowNull: true, field: 'pillar_name' },
      platform: { type: DataTypes.STRING, allowNull: false },
      format: { type: DataTypes.STRING, allowNull: false },
      topic: { type: DataTypes.STRING, allowNull: true },
      objective: { type: DataTypes.STRING, allowNull: true },
      hook: { type: DataTypes.TEXT, allowNull: true },
      cta: { type: DataTypes.STRING, allowNull: true },
      contentConcept: { type: DataTypes.TEXT, allowNull: true, field: 'content_concept' },
      hashtags: { type: DataTypes.JSON, allowNull: true },
      bestTime: { type: DataTypes.STRING, allowNull: true, field: 'best_time' },
      creativeId: { type: DataTypes.INTEGER, allowNull: true, field: 'creative_id' },
      videoId: { type: DataTypes.INTEGER, allowNull: true, field: 'video_id' },
      status: {
        type: DataTypes.ENUM('planned', 'published', 'skipped'),
        allowNull: false,
        defaultValue: 'planned',
      },
      approvalStatus: {
        type: DataTypes.ENUM('pending', 'approved', 'rejected'),
        allowNull: false,
        defaultValue: 'approved',
        field: 'approval_status',
      },
      source: {
        type: DataTypes.ENUM('manual', 'ai_generated'),
        allowNull: false,
        defaultValue: 'manual',
      },
    },
    {
      tableName: 'calendar_entries',
      underscored: true,
      timestamps: true,
    }
  );

  return CalendarEntry;
};
