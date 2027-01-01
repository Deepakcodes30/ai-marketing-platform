module.exports = (sequelize, DataTypes) => {
  const Organization = sequelize.define(
    'Organization',
    {
      id: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true,
      },
      name: {
        type: DataTypes.STRING,
        allowNull: false,
      },
      website: {
        type: DataTypes.STRING,
        allowNull: true,
      },
      industry: {
        type: DataTypes.STRING,
        allowNull: false,
      },
      country: {
        type: DataTypes.STRING,
        allowNull: false,
      },
      currency: {
        type: DataTypes.STRING,
        allowNull: false,
      },
      businessType: {
        type: DataTypes.STRING,
        allowNull: false,
        field: 'business_type',
      },
      description: {
        type: DataTypes.TEXT,
        allowNull: false,
      },
      targetMarket: {
        type: DataTypes.TEXT,
        allowNull: true,
        field: 'target_market',
      },
      businessStage: {
        type: DataTypes.STRING,
        allowNull: false,
        field: 'business_stage',
      },
      // IANA time zone of the business ("Asia/Kolkata"): the clock times of its plans and schedules mean this zone. Null = not chosen yet (see businessTimezone.service).
      timezone: { type: DataTypes.STRING(64), allowNull: true },
      // Nullable by design - no plan assigned means unrestricted access
      // (see requireFeature middleware). Nothing is gated until this is
      // deliberately set.
      planId: {
        type: DataTypes.INTEGER,
        allowNull: true,
        field: 'plan_id',
      },
      status: { type: DataTypes.STRING(12), allowNull: false, defaultValue: 'active' }, // active | suspended, see accountStatus.service
      suspendedAt: { type: DataTypes.DATE, allowNull: true, field: 'suspended_at' },
    },
    {
      tableName: 'organizations',
      underscored: true,
      timestamps: true,
    }
  );

  return Organization;
};
