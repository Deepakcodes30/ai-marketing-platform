require('../helpers/env');
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { goalPhase, isCurrentGoal, GOAL_STATUSES } = require('../../src/utils/goalStatus.util');

const TODAY = '2026-11-21';

describe('which marketing goals are current', () => {
  test('an active goal inside its dates, or with no dates, is current', () => {
    assert.equal(goalPhase({ status: 'active', startDate: '2026-11-01', targetDate: '2026-12-31' }, TODAY), 'current');
    assert.equal(goalPhase({ status: 'active' }, TODAY), 'current');
    assert.equal(goalPhase({ status: 'active', targetDate: '2026-11-21' }, TODAY), 'current', 'the target day itself is still live');
    assert.equal(goalPhase({ status: 'active', startDate: '2026-11-21' }, TODAY), 'current', 'and so is the start day');
  });

  test('an active goal past its target date has ended (worked out from the date, never stored)', () => {
    assert.equal(goalPhase({ status: 'active', targetDate: '2026-11-20' }, TODAY), 'ended');
    assert.equal(isCurrentGoal({ status: 'active', targetDate: '2025-01-01' }, TODAY), false);
  });

  test('a goal that has not started yet is upcoming, not current', () => {
    assert.equal(goalPhase({ status: 'active', startDate: '2026-11-22' }, TODAY), 'upcoming');
  });

  test('a status the person chose always wins over the dates', () => {
    for (const status of ['paused', 'completed', 'archived']) {
      assert.equal(goalPhase({ status, targetDate: '2099-01-01' }, TODAY), status);
      assert.equal(isCurrentGoal({ status, targetDate: '2099-01-01' }, TODAY), false);
    }
  });

  test('dates may arrive as full timestamps or Date objects', () => {
    assert.equal(goalPhase({ status: 'active', targetDate: '2026-11-20T00:00:00.000Z' }, TODAY), 'ended');
    assert.equal(goalPhase({ status: 'active', targetDate: new Date('2099-01-01') }, TODAY), 'current');
  });

  test('the allowed statuses are exactly the four the person can choose', () => {
    assert.deepEqual(GOAL_STATUSES, ['active', 'paused', 'completed', 'archived']);
  });
});
