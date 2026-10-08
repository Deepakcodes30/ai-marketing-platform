module.exports = (sequelize, DataTypes) => {
  const ExternalPost = sequelize.define(
    'ExternalPost',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      organizationId: { type: DataTypes.INTEGER, allowNull: false, field: 'organization_id' },
      platform: { type: DataTypes.STRING, allowNull: false },
      text: { type: DataTypes.TEXT, allowNull: false },
      topic: { type: DataTypes.STRING, allowNull: true },
      url: { type: DataTypes.STRING, allowNull: true },
      platformPostId: { type: DataTypes.STRING, allowNull: true, field: 'platform_post_id' },
      source: { type: DataTypes.ENUM('import', 'sync'), allowNull: false, defaultValue: 'import' },
      publishedAt: { type: DataTypes.DATE, allowNull: true, field: 'published_at' },
    },
    { tableName: 'external_posts', underscored: true, timestamps: true }
  );
  return ExternalPost;
};
