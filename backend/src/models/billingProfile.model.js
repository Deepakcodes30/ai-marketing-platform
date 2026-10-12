module.exports = (sequelize, DataTypes) => sequelize.define(
  'BillingProfile',
  {
    organizationId: { type: DataTypes.INTEGER, primaryKey: true, field: 'organization_id' },
    legalName: { type: DataTypes.STRING(200), allowNull: false, field: 'legal_name' },
    gstin: { type: DataTypes.STRING(15), allowNull: true },
    stateCode: { type: DataTypes.STRING(2), allowNull: false, field: 'state_code' },
    address: { type: DataTypes.STRING(500), allowNull: false },
    email: { type: DataTypes.STRING(255), allowNull: false },
  },
  { tableName: 'billing_profiles', underscored: true, timestamps: true }
);
