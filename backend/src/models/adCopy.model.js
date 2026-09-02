module.exports = (sequelize, DataTypes) => {
  const AdCopy = sequelize.define(
    'AdCopy',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      organizationId: { type: DataTypes.INTEGER, allowNull: false, field: 'organization_id' },
      topic: { type: DataTypes.STRING, allowNull: true },
      productName: { type: DataTypes.STRING, allowNull: true, field: 'product_name' },
      hookId: { type: DataTypes.INTEGER, allowNull: true, field: 'hook_id' },
      // Shared across every piece generated together as one Variant Set -
      // groups them for display without needing a separate table.
      batchId: { type: DataTypes.STRING, allowNull: true, field: 'batch_id' },
      primaryText: { type: DataTypes.TEXT, allowNull: false, field: 'primary_text' },
      headline: { type: DataTypes.STRING, allowNull: false },
      description: { type: DataTypes.STRING, allowNull: true },
      cta: { type: DataTypes.STRING, allowNull: true },
      source: {
        type: DataTypes.ENUM('manual', 'ai_generated'),
        allowNull: false,
        defaultValue: 'manual',
      },
    },
    {
      tableName: 'ad_copies',
      underscored: true,
      timestamps: true,
    }
  );

  return AdCopy;
};
