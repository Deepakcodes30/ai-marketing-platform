module.exports = (sequelize, DataTypes) => {
  const Hook = sequelize.define(
    'Hook',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      organizationId: { type: DataTypes.INTEGER, allowNull: false, field: 'organization_id' },
      topic: { type: DataTypes.STRING, allowNull: true },
      hookType: {
        type: DataTypes.ENUM(
          'curiosity',
          'pain',
          'desire',
          'contrarian',
          'story',
          'problem',
          'benefit',
          'social_proof',
          'fear',
          'education'
        ),
        allowNull: false,
        field: 'hook_type',
      },
      text: { type: DataTypes.TEXT, allowNull: false },
      pillarName: { type: DataTypes.STRING, allowNull: true, field: 'pillar_name' },
      source: {
        type: DataTypes.ENUM('manual', 'ai_generated'),
        allowNull: false,
        defaultValue: 'manual',
      },
    },
    {
      tableName: 'hooks',
      underscored: true,
      timestamps: true,
    }
  );

  return Hook;
};
