module.exports = (sequelize, DataTypes) =>
  sequelize.define(
    'ExperimentVariant',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      experimentId: { type: DataTypes.INTEGER, allowNull: false, field: 'experiment_id' },
      position: { type: DataTypes.INTEGER, allowNull: false },
      label: { type: DataTypes.STRING(120), allowNull: false },
      value: { type: DataTypes.STRING(120), allowNull: false },
      isControl: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false, field: 'is_control' },
      metaAdId: { type: DataTypes.INTEGER, allowNull: true, field: 'meta_ad_id' },
      googleAdId: { type: DataTypes.INTEGER, allowNull: true, field: 'google_ad_id' },
    },
    { tableName: 'experiment_variants', underscored: true, timestamps: true }
  );
