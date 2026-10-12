module.exports = (sequelize, DataTypes) => sequelize.define(
  'BillingWebhookEvent',
  {
    id: { type: DataTypes.BIGINT, primaryKey: true, autoIncrement: true },
    provider: { type: DataTypes.STRING(20), allowNull: false },
    eventId: { type: DataTypes.STRING(120), allowNull: false, field: 'event_id' },
    type: { type: DataTypes.STRING(60), allowNull: false },
    outcome: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'received' },
  },
  { tableName: 'billing_webhook_events', underscored: true, timestamps: true, updatedAt: false }
);
