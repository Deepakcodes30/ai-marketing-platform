module.exports = (sequelize, DataTypes) => {
  const WebsiteImport = sequelize.define(
    'WebsiteImport',
    {
      id: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true,
      },
      organizationId: {
        type: DataTypes.INTEGER,
        allowNull: false,
        field: 'organization_id',
      },
      sourceUrl: { type: DataTypes.STRING, allowNull: false, field: 'source_url' },
      pagesScraped: { type: DataTypes.JSON, allowNull: true, field: 'pages_scraped' },
      extractedData: { type: DataTypes.JSON, allowNull: false, field: 'extracted_data' },
    },
    {
      tableName: 'website_imports',
      underscored: true,
      timestamps: true,
    }
  );

  return WebsiteImport;
};
