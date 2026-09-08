module.exports = (sequelize, DataTypes) => {
  const ContentBatch = sequelize.define(
    'ContentBatch',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      organizationId: { type: DataTypes.INTEGER, allowNull: false, field: 'organization_id' },
      createdByUserId: { type: DataTypes.INTEGER, allowNull: false, field: 'created_by_user_id' },
      requestedCount: { type: DataTypes.INTEGER, allowNull: false, field: 'requested_count' },
      platforms: { type: DataTypes.JSON, allowNull: false },
      startDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'start_date' },
      productName: { type: DataTypes.STRING, allowNull: true, field: 'product_name' },
      status: { type: DataTypes.ENUM('generating', 'ready', 'failed'), allowNull: false, defaultValue: 'generating' },
    },
    { tableName: 'content_batches', underscored: true, timestamps: true }
  );
  return ContentBatch;
};
