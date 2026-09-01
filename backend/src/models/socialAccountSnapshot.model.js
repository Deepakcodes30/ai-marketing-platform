module.exports = (sequelize, DataTypes) => {
  const SocialAccountSnapshot = sequelize.define(
    'SocialAccountSnapshot',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      organizationId: { type: DataTypes.INTEGER, allowNull: false, field: 'organization_id' },
      socialAccountId: { type: DataTypes.INTEGER, allowNull: false, field: 'social_account_id' },
      followerCount: { type: DataTypes.INTEGER, allowNull: false, field: 'follower_count' },
      capturedAt: { type: DataTypes.DATE, allowNull: false, field: 'captured_at' },
    },
    {
      tableName: 'social_account_snapshots',
      underscored: true,
      timestamps: true,
    }
  );

  return SocialAccountSnapshot;
};
