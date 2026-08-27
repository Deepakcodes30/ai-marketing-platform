module.exports = (sequelize, DataTypes) => {
  const CustomerLanguageReport = sequelize.define(
    'CustomerLanguageReport',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      organizationId: { type: DataTypes.INTEGER, allowNull: false, field: 'organization_id' },
      entryCount: { type: DataTypes.INTEGER, allowNull: false, field: 'entry_count' },
      analyzedData: { type: DataTypes.JSON, allowNull: false, field: 'analyzed_data' },
    },
    {
      tableName: 'customer_language_reports',
      underscored: true,
      timestamps: true,
    }
  );

  return CustomerLanguageReport;
};
