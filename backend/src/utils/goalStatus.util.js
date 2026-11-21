const { Op } = require('sequelize');

// The ONE rule for which marketing goals count as "current". The AI context, the CMO, Home and the setup checklist all use it, so none of them can
// disagree about whether a goal is still live.
//
// A goal is stored with a status the person controls (active, paused, completed, archived). Whether its dates have passed is NOT stored: an
// active goal whose target date is behind us is "ended", and one that has not started yet is "upcoming". Neither is current.
const GOAL_STATUSES = ['active', 'paused', 'completed', 'archived'];

// Dates are compared as plain YYYY-MM-DD in UTC (the goal dates have no time or zone).
const todayIso = (now = new Date()) => now.toISOString().slice(0, 10);
const dateOnly = (d) => (d == null ? null : String(d).slice(0, 10));

// 'current' | 'upcoming' | 'ended' | 'paused' | 'completed' | 'archived'
const goalPhase = ({ status = 'active', startDate = null, targetDate = null }, today = todayIso()) => {
  if (status !== 'active') return status;
  const start = dateOnly(startDate);
  const end = dateOnly(targetDate);
  if (end && end < today) return 'ended';
  if (start && start > today) return 'upcoming';
  return 'current';
};

const isCurrentGoal = (goal, today = todayIso()) => goalPhase(goal, today) === 'current';

// The same rule as a database filter.
const currentGoalWhere = (today = todayIso()) => ({
  status: 'active',
  [Op.and]: [
    { [Op.or]: [{ startDate: null }, { startDate: { [Op.lte]: today } }] },
    { [Op.or]: [{ targetDate: null }, { targetDate: { [Op.gte]: today } }] },
  ],
});

module.exports = { GOAL_STATUSES, todayIso, goalPhase, isCurrentGoal, currentGoalWhere };
