module.exports = (sequelize, DataTypes) =>
  sequelize.define(
    'ExperimentMeasurement',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      experimentId: { type: DataTypes.INTEGER, allowNull: false, field: 'experiment_id' },
      variantId: { type: DataTypes.INTEGER, allowNull: false, field: 'variant_id' },
      windowSince: { type: DataTypes.DATEONLY, allowNull: false, field: 'window_since' },
      windowUntil: { type: DataTypes.DATEONLY, allowNull: false, field: 'window_until' },
      impressions: { type: DataTypes.BIGINT, allowNull: false, defaultValue: 0 },
      clicks: { type: DataTypes.BIGINT, allowNull: false, defaultValue: 0 },
      conversions: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
      spend: { type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
      measuredAt: { type: DataTypes.DATE, allowNull: false, field: 'measured_at' },
    },
    { tableName: 'experiment_measurements', underscored: true, timestamps: true }
  );
