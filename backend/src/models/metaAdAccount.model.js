module.exports = (sequelize, DataTypes) => {
  const MetaAdAccount = sequelize.define(
    'MetaAdAccount',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      organizationId: { type: DataTypes.INTEGER, allowNull: false, field: 'organization_id' },
      metaAdAccountId: { type: DataTypes.STRING, allowNull: false, field: 'meta_ad_account_id' },
      name: { type: DataTypes.STRING, allowNull: true },
      currency: { type: DataTypes.STRING, allowNull: true },
      timezoneName: { type: DataTypes.STRING, allowNull: true, field: 'timezone_name' },
      accountStatus: { type: DataTypes.STRING, allowNull: true, field: 'account_status' },
      accessToken: { type: DataTypes.TEXT, allowNull: false, field: 'access_token' },
      websiteVisitorsAudienceId: { type: DataTypes.STRING, allowNull: true, field: 'website_visitors_audience_id' },
      // Generalizes websiteVisitorsAudienceId (kept for backward
      // compatibility - an already-created audience from before this
      // field existed is reused rather than recreated) to every real
      // source type this app can build a Custom Audience from: website
      // visitors, add-to-cart, initiated checkout, purchasers,
      // high-value purchasers, repeat purchasers. Keyed by source type.
      sourceAudienceIds: { type: DataTypes.JSON, allowNull: true, field: 'source_audience_ids' },
      // The real Meta pixel ID (not this app's own row id) this account's
      // conversion tracking and retargeting should use - explicitly
      // chosen by the user, never inferred as "whichever pixel comes
      // first" from an account that can have several (an old website, a
      // current one, even a different brand sharing the same ad account).
      primaryPixelId: { type: DataTypes.STRING, allowNull: true, field: 'primary_pixel_id' },
      lookalikeAudienceIds: { type: DataTypes.JSON, allowNull: true, field: 'lookalike_audience_ids' },
      connectedByUserId: { type: DataTypes.INTEGER, allowNull: false, field: 'connected_by_user_id' },
      status: { type: DataTypes.ENUM('connected', 'revoked'), allowNull: false, defaultValue: 'connected' },
      lastSyncedAt: { type: DataTypes.DATE, allowNull: true, field: 'last_synced_at' },
    },
    {
      tableName: 'meta_ad_accounts',
      underscored: true,
      timestamps: true,
      defaultScope: {
        // Never accidentally leak the encrypted token blob to a generic
        // findAll()/findOne() caller - callers needing it must ask for it
        // explicitly via unscoped().
        attributes: { exclude: ['accessToken'] },
      },
    }
  );
  return MetaAdAccount;
};
