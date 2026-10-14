module.exports = (sequelize, DataTypes) => sequelize.define(
  'BillingNotification',
  {
    id: { type: DataTypes.BIGINT, primaryKey: true, autoIncrement: true },
    organizationId: { type: DataTypes.INTEGER, allowNull: false, field: 'organization_id' },
    kind: { type: DataTypes.STRING(30), allowNull: false },
    dedupeKey: { type: DataTypes.STRING(80), allowNull: false, field: 'dedupe_key' },
    status: { type: DataTypes.STRING(10), allowNull: false, defaultValue: 'pending' }, // pending | sent | failed (gave up)
    payload: { type: DataTypes.JSON, allowNull: true }, // { to: [..], subject, text } - the finished message; never a secret
    sentTo: { type: DataTypes.JSON, allowNull: true, field: 'sent_to' },
    attempts: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    nextAttemptAt: { type: DataTypes.DATE, allowNull: true, field: 'next_attempt_at' },
    lastError: { type: DataTypes.STRING(60), allowNull: true, field: 'last_error' },
    sentAt: { type: DataTypes.DATE, allowNull: true, field: 'sent_at' },
  },
  { tableName: 'billing_notifications', underscored: true, timestamps: true, updatedAt: false }
);
