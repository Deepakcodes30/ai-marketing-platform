module.exports = (sequelize, DataTypes) => {
  const ContentStrategy = sequelize.define(
    'ContentStrategy',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      organizationId: { type: DataTypes.INTEGER, allowNull: false, field: 'organization_id' },
      strategy: { type: DataTypes.JSON, allowNull: false },
    },
    {
      tableName: 'content_strategies',
      underscored: true,
      timestamps: true,
    }
  );

  return ContentStrategy;
};
