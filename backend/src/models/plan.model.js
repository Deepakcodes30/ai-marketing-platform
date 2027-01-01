module.exports = (sequelize, DataTypes) => {
  const Plan = sequelize.define(
    'Plan',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      name: { type: DataTypes.STRING, allowNull: false },
      description: { type: DataTypes.TEXT, allowNull: true },
      priceMonthly: { type: DataTypes.DECIMAL(10, 2), allowNull: true, field: 'price_monthly' },
      pricePaise: { type: DataTypes.INTEGER, allowNull: true, field: 'price_paise' },
      slug: { type: DataTypes.STRING(40), allowNull: true },
      monthlyCredits: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0, field: 'monthly_credits' },
      trialDays: { type: DataTypes.INTEGER, allowNull: true, field: 'trial_days' },
      billingPeriod: { type: DataTypes.STRING(10), allowNull: false, defaultValue: 'monthly', field: 'billing_period' },
      limits: { type: DataTypes.JSON, allowNull: true },
      termOptions: { type: DataTypes.JSON, allowNull: true, field: 'term_options' }, // billing terms offered and their discounts; null = the standard ones, no discount
      isActive: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true, field: 'is_active' },
    },
    {
      tableName: 'plans',
      underscored: true,
      timestamps: true,
    }
  );

  return Plan;
};
