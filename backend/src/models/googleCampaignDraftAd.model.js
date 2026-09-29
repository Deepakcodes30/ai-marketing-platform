module.exports = (sequelize, DataTypes) => {
  const GoogleCampaignDraftAd = sequelize.define(
    'GoogleCampaignDraftAd',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      campaignDraftAdGroupId: { type: DataTypes.INTEGER, allowNull: false, field: 'campaign_draft_ad_group_id' },
      headlines: { type: DataTypes.JSON, allowNull: false },
      descriptions: { type: DataTypes.JSON, allowNull: false },
      finalUrl: { type: DataTypes.TEXT, allowNull: false, field: 'final_url' },
      path1: { type: DataTypes.STRING, allowNull: true },
      googleAdId: { type: DataTypes.STRING, allowNull: true, field: 'google_ad_id' },
    },
    { tableName: 'google_campaign_draft_ads', underscored: true, timestamps: true }
  );
  return GoogleCampaignDraftAd;
};
