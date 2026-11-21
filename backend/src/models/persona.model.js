module.exports = (sequelize, DataTypes) => {
  const Persona = sequelize.define(
    'Persona',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      organizationId: { type: DataTypes.INTEGER, allowNull: false, field: 'organization_id' },
      name: { type: DataTypes.STRING, allowNull: false },
      demographics: { type: DataTypes.JSON, allowNull: true },
      goals: { type: DataTypes.JSON, allowNull: true },
      painPoints: { type: DataTypes.JSON, allowNull: true, field: 'pain_points' },
      desires: { type: DataTypes.JSON, allowNull: true },
      objections: { type: DataTypes.JSON, allowNull: true },
      buyingTriggers: { type: DataTypes.JSON, allowNull: true, field: 'buying_triggers' },
      buyingBarriers: { type: DataTypes.JSON, allowNull: true, field: 'buying_barriers' },
      preferredChannels: { type: DataTypes.JSON, allowNull: true, field: 'preferred_channels' },
      contentPreferences: { type: DataTypes.JSON, allowNull: true, field: 'content_preferences' },
      isPrimary: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false, field: 'is_primary' },
      source: {
        type: DataTypes.ENUM('manual', 'ai_generated'),
        allowNull: false,
        defaultValue: 'manual',
      },
    },
    {
      tableName: 'personas',
      underscored: true,
      timestamps: true,
    }
  );

  return Persona;
};
