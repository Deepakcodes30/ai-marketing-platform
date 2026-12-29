module.exports = (sequelize, DataTypes) => {
  const SocialPost = sequelize.define(
    'SocialPost',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      organizationId: { type: DataTypes.INTEGER, allowNull: false, field: 'organization_id' },
      socialAccountId: { type: DataTypes.INTEGER, allowNull: false, field: 'social_account_id' },
      calendarEntryId: { type: DataTypes.INTEGER, allowNull: true, field: 'calendar_entry_id' },
      platform: { type: DataTypes.STRING(30), allowNull: false },
      caption: { type: DataTypes.TEXT, allowNull: true },
      mediaUrls: { type: DataTypes.JSON, allowNull: true, field: 'media_urls' },
      mediaType: { type: DataTypes.ENUM('image', 'video'), allowNull: true, field: 'media_type' },
      status: {
        type: DataTypes.ENUM('draft', 'scheduled', 'published', 'failed'),
        allowNull: false,
        defaultValue: 'draft',
      },
      approvalStatus: {
        type: DataTypes.ENUM('pending', 'approved', 'rejected'),
        allowNull: false,
        defaultValue: 'pending',
        field: 'approval_status',
      },
      scheduledAt: { type: DataTypes.DATE, allowNull: true, field: 'scheduled_at' },
      publishedAt: { type: DataTypes.DATE, allowNull: true, field: 'published_at' },
      platformPostId: { type: DataTypes.STRING, allowNull: true, field: 'platform_post_id' },
      // Set just before the call that makes a post public, cleared when the outcome is known. Still set with no platform post id means "may or may not be public": see socialPost.service.
      publishAttemptAt: { type: DataTypes.DATE, allowNull: true, field: 'publish_attempt_at' },
      publishContainerId: { type: DataTypes.STRING(100), allowNull: true, field: 'publish_container_id' },
      needsPublishCheck: {
        type: DataTypes.VIRTUAL,
        get() { return !!this.getDataValue('publishAttemptAt') && !this.getDataValue('platformPostId') && this.getDataValue('status') !== 'published'; },
      },
      assetRefs: { type: DataTypes.JSON, allowNull: true, field: 'asset_refs' }, // [{sourceType, sourceId, urls}] when the post was made from a generated asset
      holdReason: { type: DataTypes.TEXT, allowNull: true, field: 'hold_reason' }, // why the image gate held this post
      errorMessage: { type: DataTypes.TEXT, allowNull: true, field: 'error_message' },
      createdByUserId: { type: DataTypes.INTEGER, allowNull: false, field: 'created_by_user_id' },
      qualityStatus: { type: DataTypes.ENUM('passed', 'needs_review', 'unjudged', 'failed'), allowNull: true, field: 'quality_status' },
      qualityEvaluationId: { type: DataTypes.INTEGER, allowNull: true, field: 'quality_evaluation_id' },
      generationProvenance: { type: DataTypes.JSON, allowNull: true, field: 'generation_provenance' },
      source: {
        type: DataTypes.ENUM('manual', 'from_calendar'),
        allowNull: false,
        defaultValue: 'manual',
      },
    },
    {
      tableName: 'social_posts',
      underscored: true,
      timestamps: true,
    }
  );

  return SocialPost;
};
