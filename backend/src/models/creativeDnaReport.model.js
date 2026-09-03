module.exports = (sequelize, DataTypes) => {
  const CreativeDnaReport = sequelize.define(
    'CreativeDnaReport',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      organizationId: { type: DataTypes.INTEGER, allowNull: false, field: 'organization_id' },
      winningHook: { type: DataTypes.STRING, allowNull: true, field: 'winning_hook' },
      winningFormat: { type: DataTypes.STRING, allowNull: true, field: 'winning_format' },
      winningAudience: { type: DataTypes.STRING, allowNull: true, field: 'winning_audience' },
      winningCtaCategory: { type: DataTypes.STRING, allowNull: true, field: 'winning_cta_category' },
      winningLengthCategory: { type: DataTypes.STRING, allowNull: true, field: 'winning_length_category' },
      winningEmotion: { type: DataTypes.STRING, allowNull: true, field: 'winning_emotion' },
      winningFunnelStage: { type: DataTypes.STRING, allowNull: true, field: 'winning_funnel_stage' },
      narrative: { type: DataTypes.TEXT, allowNull: true },
      supportingStats: { type: DataTypes.JSON, allowNull: true, field: 'supporting_stats' },
      adsAnalyzedCount: { type: DataTypes.INTEGER, allowNull: false, field: 'ads_analyzed_count' },
      createdByUserId: { type: DataTypes.INTEGER, allowNull: false, field: 'created_by_user_id' },
    },
    { tableName: 'creative_dna_reports', underscored: true, timestamps: true }
  );
  return CreativeDnaReport;
};
