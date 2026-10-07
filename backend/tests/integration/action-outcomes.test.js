const h = require('../helpers/db');
const { test, describe, after } = require('node:test');
const assert = require('node:assert/strict');
const svc = require('../../src/services/actionOutcome.service');

after(() => h.sequelize.close());
const w = (cost, conv, value, clicks = 500) => ({ impressions: 10000, clicks, cost, conversions: conv, value });
const iso = (n) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);

describe('judging whether a change helped', () => {
  test('a clear improvement while similar campaigns stayed flat is IMPROVED', () => {
    assert.equal(svc.judgeOutcome({ before: w(1000, 40, 3000), after: w(1000, 80, 6000), controls: [{ before: w(1000, 40, 3000), after: w(1000, 40, 3000) }] }).verdict, 'IMPROVED');
  });
  test('the same rise everywhere is NOT credited to the change', () => {
    assert.equal(svc.judgeOutcome({ before: w(1000, 40, 3000), after: w(1000, 80, 6000), controls: [{ before: w(1000, 40, 3000), after: w(1000, 80, 6000) }] }).verdict, 'NO_CLEAR_CHANGE');
  });
  test('a clear decline is WORSENED', () => {
    assert.equal(svc.judgeOutcome({ before: w(1000, 80, 6000), after: w(1000, 40, 3000), controls: [{ before: w(1000, 40, 3000), after: w(1000, 40, 3000) }] }).verdict, 'WORSENED');
  });
  test('too few results is INCONCLUSIVE, never a verdict from noise', () => {
    assert.equal(svc.judgeOutcome({ before: w(100, 3, 300), after: w(100, 6, 600) }).verdict, 'INCONCLUSIVE');
  });
  test('another change in the same window makes it INCONCLUSIVE', () => {
    assert.equal(svc.judgeOutcome({ before: w(1000, 40, 3000), after: w(1000, 80, 6000), otherChanges: 1 }).verdict, 'INCONCLUSIVE');
  });
  test('an incomplete window is PENDING', () => assert.equal(svc.judgeOutcome({ afterComplete: false }).verdict, 'PENDING'));
  test('without a comparison group it says the result is not corrected', () => {
    assert.ok(svc.judgeOutcome({ before: w(1000, 40, 3000), after: w(1000, 80, 6000) }).caveats.some((c) => /NOT corrected/.test(c)));
  });
});

describe('measuring real executed actions', () => {
  test('improvement is found, decided results are final, a later change makes the next one inconclusive, recent actions stay pending', async () => {
    const ws = await h.makeWorkspace();
    const acct = await h.row('meta_ad_accounts', { organization_id: ws.org, status: 'connected' });
    const T = await h.row('meta_campaigns', { organization_id: ws.org, ad_account_id: acct, objective: 'OUTCOME_SALES', status: 'ACTIVE' });
    const C = await h.row('meta_campaigns', { organization_id: ws.org, ad_account_id: acct, objective: 'OUTCOME_SALES', status: 'ACTIVE' });
    const adset = await h.row('meta_ad_sets', { organization_id: ws.org, campaign_id: T });
    for (let i = 1; i <= 30; i++) {
      const after = i < 12;
      await h.row('meta_campaign_daily_insights', { campaign_id: T, date: iso(i), spend: 150, impressions: 3000, clicks: 120, purchases: after ? 12 : 6, revenue: after ? 1200 : 600 });
      await h.row('meta_campaign_daily_insights', { campaign_id: C, date: iso(i), spend: 150, impressions: 3000, clicks: 120, purchases: 6, revenue: 600 });
    }
    const act = (type, daysAgo, extra = {}) => h.row('optimization_actions', { organization_id: ws.org, platform: 'meta', action_type: type, status: 'executed', target_type: 'meta_ad_set', target_id: adset, executed_at: new Date(Date.now() - daysAgo * 86400000), description: type, ...extra });
    const a1 = await act('increase_budget', 12);
    const out = await svc.measureOutcomes(ws.org, ws.owner.id);
    assert.equal(out.measured[0].verdict, 'IMPROVED', JSON.stringify(out));
    const listed = await svc.listOutcomes(ws.org, ws.owner.id);
    assert.equal(listed.outcomes.length, 1);
    assert.match(listed.summary, /Too early/);

    const a2 = await act('decrease_budget', 10);
    const out2 = await svc.measureOutcomes(ws.org, ws.owner.id);
    assert.ok(out2.measured.find((m) => m.actionId === a1).reused, 'a decided result is final');
    assert.equal(out2.measured.find((m) => m.actionId === a2).verdict, 'INCONCLUSIVE');

    const a3 = await act('pause_ad', 2);
    const out3 = await svc.measureOutcomes(ws.org, ws.owner.id);
    assert.equal(out3.measured.find((m) => m.actionId === a3).verdict, 'PENDING');
  });
  test('only the organization\'s own actions are measured', async () => {
    const mine = await h.makeWorkspace(); const other = await h.makeWorkspace();
    const out = await svc.measureOutcomes(mine.org, mine.owner.id);
    assert.equal(out.measured.length, 0);
    await assert.rejects(() => svc.measureOutcomes(other.org, mine.owner.id), (e) => [403, 404].includes(e.statusCode ?? e.status));
  });
});
