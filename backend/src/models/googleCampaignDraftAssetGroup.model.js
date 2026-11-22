module.exports = (sequelize, DataTypes) => {
  const GoogleCampaignDraftAssetGroup = sequelize.define(
    'GoogleCampaignDraftAssetGroup',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      campaignDraftId: { type: DataTypes.INTEGER, allowNull: false, field: 'campaign_draft_id' },
      name: { type: DataTypes.STRING, allowNull: false },
      finalUrl: { type: DataTypes.TEXT, allowNull: false, field: 'final_url' },
      headlines: { type: DataTypes.JSON, allowNull: false },
      longHeadlines: { type: DataTypes.JSON, allowNull: false, field: 'long_headlines' },
      descriptions: { type: DataTypes.JSON, allowNull: false },
      businessName: { type: DataTypes.STRING(25), allowNull: false, field: 'business_name' },
      landscapeCreativeIds: { type: DataTypes.JSON, allowNull: false, field: 'landscape_creative_ids' },
      squareCreativeIds: { type: DataTypes.JSON, allowNull: false, field: 'square_creative_ids' },
      // Despite the name, this holds the brand logo's PRIVATE STORAGE KEY (snapshotted from the
      // brand profile), not a URL - read it through storage, never fetch it. The review API
      // exposes a signed display URL as logoDisplayUrl.
      logoUrl: { type: DataTypes.TEXT, allowNull: false, field: 'logo_url' },
      // Optional search themes (signals - hints to Google about likely converters, never restrictions).
      searchThemes: { type: DataTypes.JSON, allowNull: true, field: 'search_themes' },
      youtubeVideos: { type: DataTypes.JSON, allowNull: true, field: 'youtube_videos' },
      audienceSignals: { type: DataTypes.JSON, allowNull: true, field: 'audience_signals' },
      // What happened when they were applied after creation: {attempted, applied, failed, message}.
      signalsStatus: { type: DataTypes.JSON, allowNull: true, field: 'signals_status' },
      // True when nobody chose the images and the newest creatives were used by default.
      imagesAutoSelected: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false, field: 'images_auto_selected' },
      creativeSelection: { type: DataTypes.JSON, allowNull: true, field: 'creative_selection' },
      googleAssetGroupId: { type: DataTypes.STRING, allowNull: true, field: 'google_asset_group_id' },
    },
    { tableName: 'google_campaign_draft_asset_groups', underscored: true, timestamps: true }
  );
  return GoogleCampaignDraftAssetGroup;
};
