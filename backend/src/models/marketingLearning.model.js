module.exports = (sequelize, DataTypes) =>
  sequelize.define(
    'MarketingLearning',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      organizationId: { type: DataTypes.INTEGER, allowNull: false, field: 'organization_id' },
      platform: { type: DataTypes.STRING(10), allowNull: false },
      source: { type: DataTypes.STRING(32), allowNull: false },
      dimension: { type: DataTypes.STRING(48), allowNull: false },
      value: { type: DataTypes.STRING(160), allowNull: false },
      kind: { type: DataTypes.STRING(8), allowNull: false },
      dedupeKey: { type: DataTypes.CHAR(40), allowNull: false, field: 'dedupe_key' },
      claim: { type: DataTypes.TEXT, allowNull: false },
      scope: { type: DataTypes.JSON, allowNull: true },
      evidence: { type: DataTypes.JSON, allowNull: true },
      status: { type: DataTypes.STRING(14), allowNull: false, defaultValue: 'hypothesis' },
      observations: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
      replications: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
      contradictions: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
      appliedCount: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0, field: 'applied_count' },
      betterCount: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0, field: 'better_count' },
      worseCount: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0, field: 'worse_count' },
      lastBasisKey: { type: DataTypes.STRING(24), allowNull: true, field: 'last_basis_key' },
      firstObservedAt: { type: DataTypes.DATE, allowNull: false, field: 'first_observed_at' },
      lastObservedAt: { type: DataTypes.DATE, allowNull: false, field: 'last_observed_at' },
    },
    { tableName: 'marketing_learnings', underscored: true, timestamps: true }
  );
