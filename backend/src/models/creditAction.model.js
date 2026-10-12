module.exports = (sequelize, DataTypes) => sequelize.define(
  'CreditAction',
  {
    actionKey: { type: DataTypes.STRING(60), primaryKey: true, field: 'action_key' },
    credits: { type: DataTypes.INTEGER, allowNull: false },
    label: { type: DataTypes.STRING(120), allowNull: false },
    isActive: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true, field: 'is_active' },
    provisional: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
  },
  { tableName: 'credit_actions', underscored: true, timestamps: true }
);
