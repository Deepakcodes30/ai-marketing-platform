const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const f = require('../../src/services/planFreshness.service');

const plan = { id: 4, adAccountId: 7, budgetCurrency: 'USD', budgetAmount: '300.00', budgetType: 'DAILY', goalDescription: 'Sell more backpacks', businessBrainVersion: 3, strategyVersion: 2, createdAt: new Date('2026-11-01') };
const request = { adAccountId: 7, currency: 'USD', budgetAmount: 300, budgetType: 'DAILY', goalDescription: 'Sell more backpacks' };
const versions = { businessBrain: 3, strategy: 2 };
const run = (p = {}, r = {}, v = {}) => f.check({ plan: { ...plan, ...p }, request: { ...request, ...r }, versions: { ...versions, ...v } });
const fields = (res) => res.changes.map((c) => c.field);

describe('a plan that still matches', () => {
  test('is current, with nothing changed', () => {
    const r = run();
    assert.equal(r.status, 'current'); assert.deepEqual(r.changes, []); assert.equal(r.reusedAsHistory, false); assert.equal(r.planId, 4);
  });
  test('goal wording is compared without regard to case or spacing', () => assert.equal(run({}, { goalDescription: '  sell MORE   backpacks ' }).status, 'current'));
  test('money is compared to the cent, not as text', () => assert.equal(run({ budgetAmount: '300.0' }, { budgetAmount: 300.001 }).status, 'current'));
});

describe('each material change is named', () => {
  test('ad account', () => assert.deepEqual(fields(run({}, { adAccountId: 9 })), ['adAccount']));
  test('currency', () => assert.deepEqual(fields(run({}, { currency: 'inr' })), ['currency']));
  test('budget amount', () => { const r = run({}, { budgetAmount: 450 }); assert.deepEqual(fields(r), ['budgetAmount']); assert.equal(r.changes[0].was, '300.00'); assert.equal(r.changes[0].now, '450.00'); });
  test('budget type', () => assert.deepEqual(fields(run({}, { budgetType: 'LIFETIME' })), ['budgetType']));
  test('goal', () => assert.deepEqual(fields(run({}, { goalDescription: 'Get bookings for the spring trip' })), ['goal']));
  test('Business Brain version', () => { const r = run({}, {}, { businessBrain: 5 }); assert.deepEqual(fields(r), ['businessBrain']); assert.match(r.changes[0].now, /version 5/); });
  test('strategy version, appearing or disappearing', () => {
    assert.deepEqual(fields(run({}, {}, { strategy: 3 })), ['strategy']);
    assert.deepEqual(fields(run({}, {}, { strategy: null })), ['strategy']);
    assert.deepEqual(fields(run({ strategyVersion: null }, {}, { strategy: 1 })), ['strategy']);
  });
  test('several at once are all listed, and the status is changed', () => {
    const r = run({}, { budgetAmount: 100, goalDescription: 'other goal' }, { businessBrain: 4 });
    assert.equal(r.status, 'changed'); assert.deepEqual(fields(r).sort(), ['budgetAmount', 'businessBrain', 'goal']);
  });
  test('an unsaved account on the plan or request is not a change', () => { assert.equal(run({ adAccountId: null }, { adAccountId: 9 }).status, 'current'); assert.equal(run({}, { adAccountId: null }).status, 'current'); });
});

describe('an older plan that never recorded its versions', () => {
  test('is unverified, not changed, when nothing else differs', () => assert.equal(run({ businessBrainVersion: null, strategyVersion: null }).status, 'unverified'));
  test('is still changed when something it did record differs', () => assert.equal(run({ businessBrainVersion: null }, { budgetAmount: 1 }).status, 'changed'));
});

describe('the words used', () => {
  test('the error lists what changed and the two ways forward', () => {
    const r = run({}, { budgetAmount: 450 });
    assert.match(f.outOfDateMessage(r), /out of date: the budget is different/i);
    assert.deepEqual(f.outOfDateDetails(r).options, ['replan', 'reuse_as_background']);
    assert.equal(f.outOfDateDetails(r).changes.length, 1);
  });
  test('an outdated plan is presented to the AI as background that loses to the current facts', () => assert.match(f.historyNote(run({}, { budgetAmount: 450 })), /OUTDATED.*background only.*follow the goal, budget and facts above/s));
});
