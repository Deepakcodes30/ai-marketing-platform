module.exports = (sequelize, DataTypes) => {
  const Product = sequelize.define(
    'Product',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      organizationId: { type: DataTypes.INTEGER, allowNull: false, field: 'organization_id' },
      name: { type: DataTypes.STRING, allowNull: false },
      description: { type: DataTypes.TEXT, allowNull: true },
      price: { type: DataTypes.DECIMAL(10, 2), allowNull: true },
      cost: { type: DataTypes.DECIMAL(10, 2), allowNull: true },
      category: { type: DataTypes.STRING, allowNull: true },
      images: { type: DataTypes.JSON, allowNull: true },
      features: { type: DataTypes.JSON, allowNull: true },
      benefits: { type: DataTypes.JSON, allowNull: true },
      usp: { type: DataTypes.TEXT, allowNull: true },
      targetAudience: { type: DataTypes.TEXT, allowNull: true, field: 'target_audience' },
      inventory: { type: DataTypes.INTEGER, allowNull: true },
      url: { type: DataTypes.STRING, allowNull: true },
      source: {
        type: DataTypes.ENUM('manual', 'website_import'),
        allowNull: false,
        defaultValue: 'manual',
      },
    },
    {
      tableName: 'products',
      underscored: true,
      timestamps: true,
    }
  );

  return Product;
};
