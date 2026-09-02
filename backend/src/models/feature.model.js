module.exports = (sequelize, DataTypes) => {
  const Feature = sequelize.define(
    'Feature',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      key: { type: DataTypes.STRING, allowNull: false, unique: true },
      name: { type: DataTypes.STRING, allowNull: false },
      description: { type: DataTypes.TEXT, allowNull: true },
      category: { type: DataTypes.STRING, allowNull: true },
    },
    {
      tableName: 'features',
      underscored: true,
      timestamps: true,
    }
  );

  return Feature;
};
