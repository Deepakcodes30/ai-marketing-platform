module.exports = (sequelize, DataTypes) =>
  sequelize.define(
    'GoogleSearchTermProposal',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      organizationId: { type: DataTypes.INTEGER, allowNull: false, field: 'organization_id' },
      adAccountId: { type: DataTypes.INTEGER, allowNull: false, field: 'ad_account_id' },
      googleCampaignRef: { type: DataTypes.INTEGER, allowNull: true, field: 'google_campaign_ref' },
      googleAdGroupRef: { type: DataTypes.INTEGER, allowNull: false, field: 'google_ad_group_ref' },
      type: { type: DataTypes.STRING(20), allowNull: false },
      dedupeKey: { type: DataTypes.CHAR(40), allowNull: false, field: 'dedupe_key' },
      payload: { type: DataTypes.JSON, allowNull: false },
      evidence: { type: DataTypes.JSON, allowNull: true },
      status: { type: DataTypes.STRING(16), allowNull: false, defaultValue: 'proposed' },
      appliedResource: { type: DataTypes.STRING(255), allowNull: true, field: 'applied_resource' },
      error: { type: DataTypes.TEXT, allowNull: true },
      decidedByUserId: { type: DataTypes.INTEGER, allowNull: true, field: 'decided_by_user_id' },
      decidedAt: { type: DataTypes.DATE, allowNull: true, field: 'decided_at' },
    },
    { tableName: 'google_search_term_proposals', underscored: true, timestamps: true }
  );
