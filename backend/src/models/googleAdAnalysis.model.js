module.exports = (sequelize, DataTypes) => {
  const GoogleAdAnalysis = sequelize.define(
    'GoogleAdAnalysis',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      organizationId: { type: DataTypes.INTEGER, allowNull: false, field: 'organization_id' },
      googleAdId: { type: DataTypes.INTEGER, allowNull: false, field: 'google_ad_id' },
      headlineTheme: { type: DataTypes.STRING, allowNull: true, field: 'headline_theme' },
      descriptionAngle: { type: DataTypes.STRING, allowNull: true, field: 'description_angle' },
      hasNumbers: { type: DataTypes.BOOLEAN, allowNull: true, field: 'has_numbers' },
      hasPrice: { type: DataTypes.BOOLEAN, allowNull: true, field: 'has_price' },
      lengthCategory: { type: DataTypes.STRING, allowNull: true, field: 'length_category' },
      analyzedAt: { type: DataTypes.DATE, allowNull: false, field: 'analyzed_at' },
    },
    { tableName: 'google_ad_analyses', underscored: true, timestamps: true }
  );
  return GoogleAdAnalysis;
};
