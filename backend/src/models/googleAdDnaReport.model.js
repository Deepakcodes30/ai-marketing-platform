module.exports = (sequelize, DataTypes) => {
  const GoogleAdDnaReport = sequelize.define(
    'GoogleAdDnaReport',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      organizationId: { type: DataTypes.INTEGER, allowNull: false, field: 'organization_id' },
      winningHeadlineTheme: { type: DataTypes.STRING, allowNull: true, field: 'winning_headline_theme' },
      winningDescriptionAngle: { type: DataTypes.STRING, allowNull: true, field: 'winning_description_angle' },
      winningHasNumbers: { type: DataTypes.BOOLEAN, allowNull: true, field: 'winning_has_numbers' },
      winningHasPrice: { type: DataTypes.BOOLEAN, allowNull: true, field: 'winning_has_price' },
      winningLengthCategory: { type: DataTypes.STRING, allowNull: true, field: 'winning_length_category' },
      narrative: { type: DataTypes.TEXT, allowNull: true },
      supportingStats: { type: DataTypes.JSON, allowNull: true, field: 'supporting_stats' },
      adsAnalyzedCount: { type: DataTypes.INTEGER, allowNull: false, field: 'ads_analyzed_count' },
      basis: { type: DataTypes.STRING(16), allowNull: true },
      createdByUserId: { type: DataTypes.INTEGER, allowNull: false, field: 'created_by_user_id' },
    },
    { tableName: 'google_ad_dna_reports', underscored: true, timestamps: true }
  );
  return GoogleAdDnaReport;
};
