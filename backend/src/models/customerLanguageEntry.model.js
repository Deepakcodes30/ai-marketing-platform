module.exports = (sequelize, DataTypes) => {
  const CustomerLanguageEntry = sequelize.define(
    'CustomerLanguageEntry',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      organizationId: { type: DataTypes.INTEGER, allowNull: false, field: 'organization_id' },
      sourceType: {
        type: DataTypes.ENUM('review', 'comment', 'support_conversation', 'survey_response', 'testimonial'),
        allowNull: false,
        field: 'source_type',
      },
      content: { type: DataTypes.TEXT, allowNull: false },
    },
    {
      tableName: 'customer_language_entries',
      underscored: true,
      timestamps: true,
    }
  );

  return CustomerLanguageEntry;
};
