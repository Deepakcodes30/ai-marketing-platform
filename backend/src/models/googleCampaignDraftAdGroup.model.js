module.exports = (sequelize, DataTypes) => {
  const GoogleCampaignDraftAdGroup = sequelize.define(
    'GoogleCampaignDraftAdGroup',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      campaignDraftId: { type: DataTypes.INTEGER, allowNull: false, field: 'campaign_draft_id' },
      name: { type: DataTypes.STRING, allowNull: false },
      keywords: { type: DataTypes.JSON, allowNull: true },
      audienceKeywords: { type: DataTypes.JSON, allowNull: true, field: 'audience_keywords' },
      googleAdGroupId: { type: DataTypes.STRING, allowNull: true, field: 'google_ad_group_id' },
    },
    { tableName: 'google_campaign_draft_ad_groups', underscored: true, timestamps: true }
  );
  return GoogleCampaignDraftAdGroup;
};
