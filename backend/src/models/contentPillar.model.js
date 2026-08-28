module.exports = (sequelize, DataTypes) => {
  const ContentPillar = sequelize.define(
    'ContentPillar',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      organizationId: { type: DataTypes.INTEGER, allowNull: false, field: 'organization_id' },
      name: { type: DataTypes.STRING, allowNull: false },
      description: { type: DataTypes.TEXT, allowNull: true },
      objective: { type: DataTypes.TEXT, allowNull: true },
      exampleTopics: { type: DataTypes.JSON, allowNull: true, field: 'example_topics' },
      source: {
        type: DataTypes.ENUM('manual', 'ai_generated'),
        allowNull: false,
        defaultValue: 'manual',
      },
    },
    {
      tableName: 'content_pillars',
      underscored: true,
      timestamps: true,
    }
  );

  return ContentPillar;
};
