module.exports = (sequelize, DataTypes) => {
  const AiDebugCapture = sequelize.define(
    'AiDebugCapture',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      requestId: { type: DataTypes.STRING(80), allowNull: false, field: 'request_id' },
      operation: { type: DataTypes.STRING(80), allowNull: false },
      provider: { type: DataTypes.STRING(40), allowNull: true },
      model: { type: DataTypes.STRING(120), allowNull: true },
      kind: { type: DataTypes.STRING(40), allowNull: false },
      responseChars: { type: DataTypes.INTEGER, allowNull: false, field: 'response_chars' },
      truncated: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      payload: { type: DataTypes.TEXT('medium'), allowNull: false }, // encrypted; never read it directly
      expiresAt: { type: DataTypes.DATE, allowNull: false, field: 'expires_at' },
    },
    { tableName: 'ai_debug_captures', underscored: true, timestamps: true }
  );
  return AiDebugCapture;
};
