module.exports = (sequelize, DataTypes) => {
  const Competitor = sequelize.define(
    'Competitor',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      organizationId: { type: DataTypes.INTEGER, allowNull: false, field: 'organization_id' },
      name: { type: DataTypes.STRING, allowNull: false },
      website: { type: DataTypes.STRING, allowNull: true },
      source: {
        type: DataTypes.ENUM('manual', 'ai_suggested'),
        allowNull: false,
        defaultValue: 'manual',
      },
    },
    {
      tableName: 'competitors',
      underscored: true,
      timestamps: true,
    }
  );

  return Competitor;
};
