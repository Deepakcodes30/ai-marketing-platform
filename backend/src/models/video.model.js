module.exports = (sequelize, DataTypes) => {
  const Video = sequelize.define(
    'Video',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      organizationId: { type: DataTypes.INTEGER, allowNull: false, field: 'organization_id' },
      scriptId: { type: DataTypes.INTEGER, allowNull: true, field: 'script_id' },
      topic: { type: DataTypes.STRING, allowNull: true },
      scenes: { type: DataTypes.JSON, allowNull: true },
      musicUrl: { type: DataTypes.STRING, allowNull: true, field: 'music_url' },
      videoUrl: { type: DataTypes.STRING, allowNull: true, field: 'video_url' },
      hasVoiceover: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false, field: 'has_voiceover' },
      status: {
        type: DataTypes.ENUM('pending', 'completed', 'failed'),
        allowNull: false,
        defaultValue: 'pending',
      },
      errorMessage: { type: DataTypes.TEXT, allowNull: true, field: 'error_message' },
      source: {
        type: DataTypes.ENUM('manual', 'ai_generated'),
        allowNull: false,
        defaultValue: 'ai_generated',
      },
      generationMethod: { type: DataTypes.ENUM('slideshow', 'ai_reel'), allowNull: false, defaultValue: 'slideshow', field: 'generation_method' },
      videoStyle: { type: DataTypes.ENUM('ugc', 'cinematic', 'voiceover'), allowNull: true, field: 'video_style' },
      productId: { type: DataTypes.INTEGER, allowNull: true, field: 'product_id' },
      estimatedCostUsd: { type: DataTypes.DECIMAL(6, 3), allowNull: true, field: 'estimated_cost_usd' },
      providerRequestId: { type: DataTypes.STRING(120), allowNull: true, field: 'provider_request_id' },
      creditHoldId: { type: DataTypes.BIGINT, allowNull: true, field: 'credit_hold_id' },
      recoveryClaimedAt: { type: DataTypes.DATE, allowNull: true, field: 'recovery_claimed_at' },
      // the video-specific review (see services/qualityJudge/videoReview) and the content opportunity it was built from
      qualityStatus: { type: DataTypes.ENUM('passed', 'needs_review', 'failed'), allowNull: true, field: 'quality_status' },
      quality: { type: DataTypes.JSON, allowNull: true },
      opportunityId: { type: DataTypes.INTEGER, allowNull: true, field: 'opportunity_id' },
      metaVideos: { type: DataTypes.JSON, allowNull: true, field: 'meta_videos' },
    },
    {
      tableName: 'videos',
      underscored: true,
      timestamps: true,
    }
  );

  return Video;
};
