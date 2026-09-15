module.exports = (sequelize, DataTypes) => {
  const OAuthState = sequelize.define(
    'OAuthState',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      nonce: { type: DataTypes.STRING, allowNull: false, unique: true },
      usedAt: { type: DataTypes.DATE, allowNull: true, field: 'used_at' },
    },
    { tableName: 'oauth_states', underscored: true, timestamps: true }
  );

  return OAuthState;
};
