module.exports = (sequelize, DataTypes) => {
  const StorePrivacyRequest = sequelize.define(
    'StorePrivacyRequest',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      organizationId: { type: DataTypes.INTEGER, allowNull: false, field: 'organization_id' },
      storeConnectionId: { type: DataTypes.INTEGER, allowNull: true, field: 'store_connection_id' },
      provider: { type: DataTypes.STRING(30), allowNull: false },
      shopDomain: { type: DataTypes.STRING, allowNull: false, field: 'shop_domain' },
      kind: { type: DataTypes.ENUM('data_request', 'customer_redact', 'shop_redact'), allowNull: false },
      dedupeKey: { type: DataTypes.STRING(128), allowNull: false, field: 'dedupe_key' },
      status: { type: DataTypes.ENUM('open', 'done'), allowNull: false, defaultValue: 'open' },
      orderCount: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0, field: 'order_count' },
      summary: { type: DataTypes.STRING(500), allowNull: true },
      // the customer's data held for a data request: only read through the owner-only download, cleared after KEEP_DAYS
      result: { type: DataTypes.JSON, allowNull: true },
      dueAt: { type: DataTypes.DATE, allowNull: false, field: 'due_at' },
      completedAt: { type: DataTypes.DATE, allowNull: true, field: 'completed_at' },
    },
    { tableName: 'store_privacy_requests', underscored: true, timestamps: true, defaultScope: { attributes: { exclude: ['result'] } } }
  );
  return StorePrivacyRequest;
};
