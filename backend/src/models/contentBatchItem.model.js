module.exports = (sequelize, DataTypes) => {
  const ContentBatchItem = sequelize.define(
    'ContentBatchItem',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      batchId: { type: DataTypes.INTEGER, allowNull: false, field: 'batch_id' },
      organizationId: { type: DataTypes.INTEGER, allowNull: false, field: 'organization_id' },
      calendarEntryId: { type: DataTypes.INTEGER, allowNull: true, field: 'calendar_entry_id' },
      hookId: { type: DataTypes.INTEGER, allowNull: true, field: 'hook_id' },
      creativeId: { type: DataTypes.INTEGER, allowNull: true, field: 'creative_id' },
      videoId: { type: DataTypes.INTEGER, allowNull: true, field: 'video_id' },
      // the video this post is waiting for while it renders; it becomes videoId when it is delivered (see contentBatch.service settlePendingVideos)
      pendingVideoId: { type: DataTypes.INTEGER, allowNull: true, field: 'pending_video_id' },
      carouselId: { type: DataTypes.INTEGER, allowNull: true, field: 'carousel_id' },
      audioSuggestion: { type: DataTypes.TEXT, allowNull: true, field: 'audio_suggestion' },
      status: { type: DataTypes.ENUM('queued', 'generating', 'ready', 'approved', 'scheduled', 'failed'), allowNull: false, defaultValue: 'generating' },
      attempts: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
      claimedUntil: { type: DataTypes.DATE, allowNull: true, field: 'claimed_until' },
      needsReview: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false, field: 'needs_review' },
      errorMessage: { type: DataTypes.TEXT, allowNull: true, field: 'error_message' },
    },
    { tableName: 'content_batch_items', underscored: true, timestamps: true }
  );
  return ContentBatchItem;
};
