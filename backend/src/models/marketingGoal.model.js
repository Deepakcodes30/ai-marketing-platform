const { GOAL_STATUSES, goalPhase } = require('../utils/goalStatus.util');

module.exports = (sequelize, DataTypes) => {
  const MarketingGoal = sequelize.define(
    'MarketingGoal',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      organizationId: { type: DataTypes.INTEGER, allowNull: false, field: 'organization_id' },
      metric: {
        type: DataTypes.ENUM(
          'revenue',
          'customers',
          'leads',
          'roas',
          'cac',
          'website_traffic',
          'social_growth',
          'engagement'
        ),
        allowNull: false,
      },
      targetValue: { type: DataTypes.DECIMAL(14, 2), allowNull: false, field: 'target_value' },
      startDate: { type: DataTypes.DATEONLY, allowNull: true, field: 'start_date' },
      targetDate: { type: DataTypes.DATEONLY, allowNull: true, field: 'target_date' },
      // What the person decided: active, paused, completed or archived. Whether the dates have passed is worked out on read (see phase).
      status: { type: DataTypes.ENUM(...GOAL_STATUSES), allowNull: false, defaultValue: 'active' },
      // Not stored: current / upcoming / ended / paused / completed / archived, from the status and today's date.
      phase: {
        type: DataTypes.VIRTUAL,
        get() {
          return goalPhase({ status: this.getDataValue('status'), startDate: this.getDataValue('startDate'), targetDate: this.getDataValue('targetDate') });
        },
      },
    },
    {
      tableName: 'marketing_goals',
      underscored: true,
      timestamps: true,
    }
  );

  return MarketingGoal;
};
