module.exports = (sequelize, DataTypes) => {
  const MetaAdCreative = sequelize.define(
    'MetaAdCreative',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      organizationId: { type: DataTypes.INTEGER, allowNull: false, field: 'organization_id' },
      adAccountId: { type: DataTypes.INTEGER, allowNull: false, field: 'ad_account_id' },
      metaCreativeId: { type: DataTypes.STRING, allowNull: false, field: 'meta_creative_id' },
      name: { type: DataTypes.STRING, allowNull: true },
      imageUrl: { type: DataTypes.TEXT, allowNull: true, field: 'image_url' },
      body: { type: DataTypes.TEXT, allowNull: true },
      title: { type: DataTypes.STRING, allowNull: true },
      objectStorySpec: { type: DataTypes.JSON, allowNull: true, field: 'object_story_spec' },
    },
    { tableName: 'meta_ad_creatives', underscored: true, timestamps: true }
  );
  return MetaAdCreative;
};
