module.exports = (sequelize, DataTypes) => {
  const CompetitorReport = sequelize.define(
    'CompetitorReport',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      competitorId: { type: DataTypes.INTEGER, allowNull: false, field: 'competitor_id' },
      analyzedData: { type: DataTypes.JSON, allowNull: false, field: 'analyzed_data' },
    },
    {
      tableName: 'competitor_reports',
      underscored: true,
      timestamps: true,
    }
  );

  return CompetitorReport;
};
