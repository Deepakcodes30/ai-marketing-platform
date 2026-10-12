module.exports = (sequelize, DataTypes) => sequelize.define(
  'CreditPack',
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    slug: { type: DataTypes.STRING(40), allowNull: false },
    credits: { type: DataTypes.INTEGER, allowNull: false },
    pricePaise: { type: DataTypes.INTEGER, allowNull: false, field: 'price_paise' },
    isActive: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true, field: 'is_active' },
  },
  { tableName: 'credit_packs', underscored: true, timestamps: true }
);
