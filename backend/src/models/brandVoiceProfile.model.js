module.exports = (sequelize, DataTypes) => {
  const BrandVoiceProfile = sequelize.define(
    'BrandVoiceProfile',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      organizationId: { type: DataTypes.INTEGER, allowNull: false, unique: true, field: 'organization_id' },
      wordsToUse: { type: DataTypes.JSON, allowNull: true, field: 'words_to_use' },
      wordsToAvoid: { type: DataTypes.JSON, allowNull: true, field: 'words_to_avoid' },
      sentenceStyle: { type: DataTypes.TEXT, allowNull: true, field: 'sentence_style' },
      emotionalTone: { type: DataTypes.TEXT, allowNull: true, field: 'emotional_tone' },
      formattingRules: { type: DataTypes.JSON, allowNull: true, field: 'formatting_rules' },
      alwaysRules: { type: DataTypes.JSON, allowNull: true, field: 'always_rules' },
      neverRules: { type: DataTypes.JSON, allowNull: true, field: 'never_rules' },
    },
    {
      tableName: 'brand_voice_profiles',
      underscored: true,
      timestamps: true,
    }
  );

  return BrandVoiceProfile;
};
