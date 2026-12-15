module.exports = (sequelize, DataTypes) => {
  const CampaignDraftAd = sequelize.define(
    'CampaignDraftAd',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      campaignDraftAdSetId: { type: DataTypes.INTEGER, allowNull: false, field: 'campaign_draft_ad_set_id' },
      name: { type: DataTypes.STRING, allowNull: false },
      headline: { type: DataTypes.STRING, allowNull: true },
      primaryText: { type: DataTypes.TEXT, allowNull: true, field: 'primary_text' },
      description: { type: DataTypes.TEXT, allowNull: true },
      ctaType: { type: DataTypes.STRING, allowNull: true, field: 'cta_type' },
      // The page this ad sends people to. NULL = the business website (the old, single destination).
      destinationUrl: { type: DataTypes.TEXT, allowNull: true, field: 'destination_url' },
      // Carousel only: one entry per card, { url, source: 'products'|'person' } or null (= the ad's own link). Cleared when the creative is swapped, since the cards change.
      cardLinks: { type: DataTypes.JSON, allowNull: true, field: 'card_links' },
      creativeSourceType: { type: DataTypes.ENUM('creative', 'carousel', 'video'), allowNull: true, field: 'creative_source_type' },
      creativeSourceId: { type: DataTypes.INTEGER, allowNull: true, field: 'creative_source_id' },
      // An existing Facebook or Instagram post used as the ad (see campaignExistingPost.service). When set, the creative source above is empty: the ad is the post itself.
      existingPost: { type: DataTypes.JSON, allowNull: true, field: 'existing_post' },
      // who chose this asset (ai | person | automatic) and why - see adAssetSelection.selectionRecord
      creativeSelection: { type: DataTypes.JSON, allowNull: true, field: 'creative_selection' },
      metaCreativeId: { type: DataTypes.STRING, allowNull: true, field: 'meta_creative_id' },
      metaAdId: { type: DataTypes.STRING, allowNull: true, field: 'meta_ad_id' },
      metaCreativeStartedAt: { type: DataTypes.DATE, allowNull: true, field: 'meta_creative_started_at' },
      metaAdStartedAt: { type: DataTypes.DATE, allowNull: true, field: 'meta_ad_started_at' },
      testBatchId: { type: DataTypes.STRING, allowNull: true, field: 'test_batch_id' },
      hookType: { type: DataTypes.STRING, allowNull: true, field: 'hook_type' },
      // Strategy-declared at generation, from controlled vocabularies (see
      // AD_ANGLES / AD_OFFERS) - what Creative DNA groups by to learn which
      // message angle and offer type actually perform.
      angle: { type: DataTypes.STRING(50), allowNull: true },
      offer: { type: DataTypes.STRING(50), allowNull: true },
    },
    { tableName: 'campaign_draft_ads', underscored: true, timestamps: true }
  );
  return CampaignDraftAd;
};
