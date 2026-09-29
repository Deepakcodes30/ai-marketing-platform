module.exports = (sequelize, DataTypes) => {
  const IdempotencyKey = sequelize.define(
    'IdempotencyKey',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      key: { type: DataTypes.STRING(255), allowNull: false, unique: true },
      status: { type: DataTypes.ENUM('pending', 'completed', 'failed'), allowNull: false, defaultValue: 'pending' },
      result: { type: DataTypes.JSON, allowNull: true },
      errorMessage: { type: DataTypes.TEXT, allowNull: true, field: 'error_message' },
    },
    { tableName: 'idempotency_keys', underscored: true, timestamps: true }
  );
  return IdempotencyKey;
};
