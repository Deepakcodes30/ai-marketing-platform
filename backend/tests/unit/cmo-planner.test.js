require('../helpers/env');
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const p = require('../../src/services/cmoPlanner');

const NOW = new Date('2026-03-10T00:00:00Z');
const ready = { now: NOW, brain: { version: 3 }, strategy: { id: 1, goal: 'grow' }, goals: [{ metric: 'revenue', targetValue: 1000, targetDate: '2026-12-31' }], connected: { meta: 1, google: 0 }, learnings: { total: 4, confirmed: 1, supported: 2, hypothesis: 1, contradicted: 0 } };
const keys = (plan) => plan.items.map((i) => i.key);

describe('the CMO plan: foundations first', () => {
  test('an empty business is told to build the foundation, in order of importance', () => {
    const plan = p.buildPlan({ now: NOW, connected: { meta: 0, google: 0 } });
    assert.deepEqual(keys(plan), ['brain', 'connect', 'goals', 'strategy']);
    assert.deepEqual(plan.items.slice(0, 2).map((i) => i.priority), ['high', 'high']);
    assert.equal(p.buildPlan({ now: NOW, brain: { version: 1 }, connected: { meta: 1, google: 0 } }).items.find((i) => i.key === 'strategy').priority, 'high', 'once the brain exists, the strategy is the next foundation');
    assert.equal(plan.readiness.filter((r) => r.ready).length, 0);
  });
  test('a business with everything in place has nothing to do - and the plan says so', () => {
    const plan = p.buildPlan(ready);
    assert.deepEqual(plan.items.filter((i) => i.kind === 'do'), []);
    assert.match(p.rulesBriefing(plan), /Nothing needs attention/);
  });
  test('goal dates: passed and close are flagged, far away is not', () => {
    const soon = p.buildPlan({ ...ready, goals: [{ metric: 'leads', targetDate: '2026-03-20' }] });
    assert.match(soon.items[0].title, /ends in 10 days/);
    const past = p.buildPlan({ ...ready, goals: [{ metric: 'leads', targetDate: '2026-03-01' }] });
    assert.match(past.items[0].title, /date has passed/); assert.match(past.items[0].why[0], /9 days ago/);
    assert.equal(p.buildPlan({ ...ready, goals: [{ metric: 'leads', targetDate: '2026-09-01' }] }).items.length, 0);
  });
});

describe('the CMO plan: media and the discipline of leaving things alone', () => {
  const rev = (o) => ({ key: 'meta:1', platform: 'meta', name: 'Diwali', outcome: 'no_action', headline: 'h', reason: 'r', observingUntil: null, ...o });
  test('pending recommendations are the top item, with what they are', () => {
    const plan = p.buildPlan({ ...ready, pendingActions: [{ description: 'Pause ad X' }, { description: 'Raise budget' }], reviews: [rev({ outcome: 'action_recommended', headline: 'Pause ad X' })] });
    assert.equal(plan.items[0].key, 'decide'); assert.equal(plan.items[0].priority, 'high');
    assert.match(plan.items[0].title, /^2 recommended changes/); assert.ok(plan.items[0].why.includes('Pause ad X'));
  });
  test('a campaign being observed is a "hold" item with the date and reason - never a to-do', () => {
    const plan = p.buildPlan({ ...ready, reviews: [rev({ outcome: 'observing', reason: 'Still in its 7-day learning period.', observingUntil: '2026-03-15T00:00:00Z' })] });
    const hold = plan.items.find((i) => i.key === 'hold:meta:1');
    assert.equal(hold.kind, 'hold'); assert.match(hold.title, /Leave "Diwali" alone/); assert.equal(hold.blockedUntil, '2026-03-15T00:00:00Z');
    assert.match(p.rulesBriefing(plan), /deliberately being left alone/);
  });
  test('healthy ("no action") campaigns do not clutter the plan', () => {
    assert.equal(p.buildPlan({ ...ready, reviews: [rev({}), rev({ key: 'meta:2' })] }).items.length, 0);
  });
  test('campaigns without enough data are grouped into one quiet item', () => {
    const plan = p.buildPlan({ ...ready, reviews: [rev({ outcome: 'insufficient_data' }), rev({ key: 'meta:2', name: 'B', outcome: 'insufficient_data' })] });
    assert.equal(plan.items.length, 1); assert.match(plan.items[0].title, /^2 campaigns without enough data/);
  });
  test('do-items come before hold-items at the same priority, high before low', () => {
    const plan = p.buildPlan({ ...ready, brain: null, reviews: [rev({ outcome: 'observing' })] });
    assert.deepEqual(plan.items.map((i) => i.kind), ['do', 'hold']);
  });
});

describe('the CMO plan: experiments and creative', () => {
  const run = { id: 4, name: 'Hook test', endsBy: '2026-03-30T00:00:00Z', summary: 'Still gathering evidence.' };
  test('a running experiment is a hold item that says the optimizer is staying away, and no new test is suggested meanwhile', () => {
    const plan = p.buildPlan({ ...ready, experiments: { running: [run] }, suggestions: [{ claim: 'c', dimension: 'angle', value: 'urgency' }] });
    assert.deepEqual(keys(plan), ['exp_running:4']);
    assert.match(plan.items[0].why.join(' '), /optimizer is not changing this campaign/);
  });
  test('a winning experiment becomes "use what it proved"; an inconclusive one is honest about teaching nothing', () => {
    const plan = p.buildPlan({ ...ready, experiments: { running: [], recentlyConcluded: [{ id: 1, name: 'A', outcome: 'winner', summary: 'B beat A.' }, { id: 2, name: 'C', outcome: 'inconclusive', summary: 'No difference.' }] } });
    assert.ok(keys(plan).includes('exp_apply:1')); assert.match(plan.items.find((i) => i.key === 'exp_inconclusive:2').why.join(' '), /Nothing was learned/);
  });
  test('with nothing running, the best unproven lesson is suggested as a test - but only if an ad account is connected', () => {
    const sugg = [{ claim: 'Urgency seen once.', dimension: 'angle', value: 'urgency' }];
    assert.ok(keys(p.buildPlan({ ...ready, suggestions: sugg })).includes('exp_next:angle:urgency'));
    assert.ok(!keys(p.buildPlan({ ...ready, connected: { meta: 0, google: 0 }, suggestions: sugg })).includes('exp_next:angle:urgency'));
  });
  test('reversed lessons are surfaced; an empty ledger is a readiness fact, never a to-do', () => {
    assert.ok(keys(p.buildPlan({ ...ready, learnings: { ...ready.learnings, contradicted: 2 } })).includes('contradicted'));
    const empty = p.buildPlan({ ...ready, learnings: { total: 0 } });
    assert.deepEqual(empty.items, []);
    assert.equal(empty.readiness.find((r) => r.key === 'learning').ready, false);
  });
});

describe('plan hygiene', () => {
  test('the plan is capped, and says how much was left out', () => {
    const reviews = Array.from({ length: 20 }, (_, i) => ({ key: `meta:${i}`, name: `C${i}`, outcome: 'observing', headline: 'h', reason: 'r' }));
    const plan = p.buildPlan({ ...ready, reviews });
    assert.equal(plan.items.length, p.MAX_ITEMS); assert.equal(plan.omitted, 8);
  });
  test('the same facts give the same fingerprint; any change in them gives a new one', () => {
    const a = p.buildPlan({ ...ready, brain: null }); const b = p.buildPlan({ ...ready, brain: null });
    assert.equal(p.fingerprintOf(a, 1), p.fingerprintOf(b, 1));
    assert.notEqual(p.fingerprintOf(a, 1), p.fingerprintOf(a, 2));
    assert.notEqual(p.fingerprintOf(a, 1), p.fingerprintOf(p.buildPlan({ ...ready, brain: null, goals: [] }), 1));
  });
  test('an AI briefing is accepted only if it adds no figure or date the plan does not contain', () => {
    const plan = p.buildPlan({ ...ready, goals: [{ metric: 'leads', targetDate: '2026-03-20' }] });
    assert.ok(p.checkBriefing('Your leads goal ends in 10 days, so it is worth checking progress now while there is time.', plan));
    assert.equal(p.checkBriefing('Your leads goal ends in 12 days, so it is worth checking progress now while there is time.', plan), null);
    assert.equal(p.checkBriefing('Revenue will grow 40% if you act now, so please check progress this week at once.', plan), null);
  });
  test('an AI briefing that is empty or runaway is rejected', () => {
    const plan = p.buildPlan({ now: NOW, connected: { meta: 0, google: 0 } });
    assert.equal(p.checkBriefing('', plan), null); assert.equal(p.checkBriefing('x'.repeat(1000), plan), null);
  });
});

describe('the CMO plan: budget across campaigns, and goal forecasts', () => {
  const allocate = require('../../src/services/budgetAllocation').allocate;
  const ok = { allowed: true };
  const C = (key, conv, o = {}) => ({ key, platform: 'meta', name: key, currency: 'INR', dailyBudget: 1000, stable: { days: 14, spend: 14000, conversions: conv, revenue: 0 }, canGive: ok, canReceive: ok, ...o });
  const base = { now: NOW, brain: { version: 3 }, strategy: { id: 1 }, goals: [{ metric: 'revenue', targetDate: '2026-12-31' }], connected: { meta: 1, google: 0 }, learnings: { total: 2, supported: 1, confirmed: 0, hypothesis: 1, contradicted: 0 } };

  test('a recommended move is one item: the amount, the evidence, the forecast range, and that the CMO never moves money itself', () => {
    const plan = p.buildPlan({ ...base, allocation: allocate([C('weak', 140), C('good', 420, { platform: 'google' })]) });
    const it = plan.items.find((i) => i.key.startsWith('alloc:'));
    assert.equal(it.kind, 'do'); assert.equal(it.priority, 'medium'); assert.equal(it.area, 'media');
    assert.match(it.title, /Move 150 INR\/day of budget from "weak" to "good"/);
    assert.match(it.why.join(' '), /3x the conversions per unit spent/); assert.match(it.why.join(' '), /Forecast over 7 days.*range/);
    assert.match(it.why.join(' '), /never moves money/);
    assert.equal(it.action.href, '/ads/campaigns?view=manage&platform=google');
  });
  test('an uncertain forecast is only a low-priority trial', () => {
    const modest = allocate([C('a', 600, { stable: { days: 30, spend: 30000, conversions: 600, revenue: 0 } }), C('b', 900, { stable: { days: 30, spend: 30000, conversions: 900, revenue: 0 } })]);
    const it = p.buildPlan({ ...base, allocation: modest }).items.find((i) => i.key.startsWith('alloc:'));
    assert.equal(it.priority, 'low'); assert.match(it.why.join(' '), /treat it as a trial/);
  });
  test('"balanced" is a hold item (keep the split); "insufficient" adds nothing', () => {
    const bal = p.buildPlan({ ...base, allocation: allocate([C('a', 140), C('b', 150)]) });
    assert.equal(bal.items[0].key, 'alloc_balanced'); assert.equal(bal.items[0].kind, 'hold');
    assert.deepEqual(p.buildPlan({ ...base, allocation: allocate([C('only', 140)]) }).items, []);
  });
  test('goal forecasts: a goal that will be missed is high priority, an uncertain one medium; on-track, achieved and not-enough-data say nothing', () => {
    const gf = (state, extra = {}) => ({ metric: 'revenue', targetValue: 1000, targetDate: '2026-04-01', forecast: { state, target: 1000, expected: 700, low: 600, high: 800, slopePerDay: 10, requiredPerDay: 30, note: 'A projection.', ...extra } });
    const off = p.buildPlan({ ...base, goalForecasts: [gf('off_track')] }).items.find((i) => i.key === 'goal_forecast:revenue');
    assert.equal(off.priority, 'high'); assert.match(off.title, /most likely be missed/); assert.match(off.why[0], /projected 700 \(80% range 600 to 800\)/);
    assert.equal(p.buildPlan({ ...base, goalForecasts: [gf('uncertain')] }).items.find((i) => i.key === 'goal_forecast:revenue').priority, 'medium');
    for (const state of ['on_track', 'achieved', 'insufficient', 'ended', 'no_date']) assert.equal(p.buildPlan({ ...base, goalForecasts: [gf(state)] }).items.length, 0, state);
  });
});
