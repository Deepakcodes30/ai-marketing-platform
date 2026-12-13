module.exports = (sequelize, DataTypes) => {
  const StoreOrder = sequelize.define(
    'StoreOrder',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      storeConnectionId: { type: DataTypes.INTEGER, allowNull: false, field: 'store_connection_id' },
      organizationId: { type: DataTypes.INTEGER, allowNull: false, field: 'organization_id' },
      externalOrderId: { type: DataTypes.STRING, allowNull: false, field: 'external_order_id' },
      orderNumber: { type: DataTypes.STRING, allowNull: true, field: 'order_number' },
      total: { type: DataTypes.DECIMAL(14, 2), allowNull: false },
      currency: { type: DataTypes.STRING, allowNull: false },
      placedAt: { type: DataTypes.DATE, allowNull: false, field: 'placed_at' },
      signals: { type: DataTypes.JSON, allowNull: false },
      metaStatus: { type: DataTypes.ENUM('pending', 'waiting', 'sent', 'failed', 'skipped'), allowNull: false, defaultValue: 'pending', field: 'meta_status' },
      // the ad account and Pixel this order is pinned to (set when it arrives, or just before its first send): later changes to the store's choice do not move it
      metaAdAccountId: { type: DataTypes.INTEGER, allowNull: true, field: 'meta_ad_account_id' },
      metaPixelId: { type: DataTypes.STRING(64), allowNull: true, field: 'meta_pixel_id' },
      metaEventId: { type: DataTypes.STRING, allowNull: true, field: 'meta_event_id' },
      metaAttempts: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0, field: 'meta_attempts' },
      metaNextAttemptAt: { type: DataTypes.DATE, allowNull: true, field: 'meta_next_attempt_at' },
      metaSentAt: { type: DataTypes.DATE, allowNull: true, field: 'meta_sent_at' },
      metaNote: { type: DataTypes.STRING, allowNull: true, field: 'meta_note' },
      googleStatus: { type: DataTypes.ENUM('pending', 'waiting', 'sent', 'failed', 'skipped'), allowNull: false, defaultValue: 'pending', field: 'google_status' },
      googleAttempts: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0, field: 'google_attempts' },
      googleNextAttemptAt: { type: DataTypes.DATE, allowNull: true, field: 'google_next_attempt_at' },
      googleSentAt: { type: DataTypes.DATE, allowNull: true, field: 'google_sent_at' },
      googleNote: { type: DataTypes.STRING, allowNull: true, field: 'google_note' },
    },
    { tableName: 'store_orders', underscored: true, timestamps: true }
  );
  return StoreOrder;
};
