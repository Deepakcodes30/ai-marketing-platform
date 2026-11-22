const h = require('../helpers/db');
const { start } = require('../helpers/http');
const { test, describe, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const cmo = require('../../src/services/cmo.service');
const ai = require('../../src/services/ai');
const { encrypt } = require('../../src/utils/tokenEncryption.util');

let srv;
before(async () => { srv = await start(); });
after(async () => { await srv.close(); await h.sequelize.close(); });
const realGenerate = ai.generateText;
afterEach(() => { ai.generateText = realGenerate; });
const aiSays = (text) => { ai.generateText = async () => text; };
const aiFails = () => { ai.generateText = async () => { throw new Error('provider down'); }; };

const plans = (org) => h.models.CmoPlan.findAll({ where: { organizationId: org }, order: [['id', 'ASC']] });
const get = (ws, token = ws.owner.token) => srv.call('GET', `/organizations/${ws.org}/cmo/plan`, { token });
const refresh = (ws, token = ws.owner.token) => srv.call('POST', `/organizations/${ws.org}/cmo/plan/refresh`, { token });
const keysOf = (plan) => plan.items.map((i) => i.key);

// A workspace that has its foundations: a brain version, a strategy, a goal and a connected Meta account.
const established = async () => {
  const ws = await h.makeWorkspace();
  await h.row('business_brain_versions', { organization_id: ws.org, version: 2 });
  await h.addStrategy(ws.org, { goal: 'grow', marketing: { summary: 'x' } });
  await h.row('marketing_goals', { organization_id: ws.org, metric: 'revenue', target_value: 1000, target_date: '2099-01-01' });
  const acct = await h.row('meta_ad_accounts', { organization_id: ws.org, connected_by_user_id: ws.owner.id, status: 'connected', access_token: encrypt('t') });
  const campaign = await h.row('meta_campaigns', { organization_id: ws.org, ad_account_id: acct, status: 'ACTIVE', name: 'Diwali' });
  return { ws, acct, campaign };
};

describe('the CMO plan from real workspace data', () => {
  test('an empty workspace is told to build its foundations, and the briefing falls back to the platform\'s own words when the AI is down', async () => {
    aiFails();
    const ws = await h.makeWorkspace();
    const r = await get(ws);
    assert.equal(r.status, 200);
    const p = r.json.data.plan;
    assert.deepEqual(keysOf(p).slice(0, 2), ['brain', 'connect']);
    assert.equal(p.briefingSource, 'rules'); assert.match(p.briefing, /need attention/);
    assert.equal(p.readiness.find((x) => x.key === 'brain').ready, false);
  });
  test('an established, quiet workspace has nothing to do and the plan says so', async () => {
    aiFails();
    const c = await established();
    const p = (await get(c.ws)).json.data.plan;
    assert.deepEqual(p.items, []); assert.match(p.briefing, /Nothing needs attention/);
    assert.ok(p.readiness.filter((x) => ['brain', 'strategy', 'goals', 'media'].includes(x.key)).every((x) => x.ready));
  });
  test('pending recommendations, an observed campaign and a running experiment all show up - the last two as "leave it alone"', async () => {
    aiFails();
    const c = await established();
    await h.row('optimization_actions', { organization_id: c.ws.org, platform: 'meta', action_type: 'pause_ad', status: 'proposed', description: 'Pause the weak ad' });
    await h.row('campaign_optimization_reviews', { organization_id: c.ws.org, platform: 'meta', campaign_key: `meta:${c.campaign}`, campaign_id: c.campaign, outcome: 'observing', outcome_since: new Date(), reviewed_at: new Date(), headline: 'Observing', reason: 'Still in its learning period.', checks: '[]', stats: JSON.stringify({ gate: { observingUntil: '2099-02-01T00:00:00.000Z' } }) });
    await h.row('experiments', { organization_id: c.ws.org, name: 'Hook test', hypothesis: 'h', dimension: 'hook', metric: 'ctr', status: 'running', min_days: 7, max_days: 28, min_impressions: 2000, min_events: 30, started_at: new Date() });
    const p = (await get(c.ws)).json.data.plan;
    assert.equal(p.items[0].key, 'decide'); assert.ok(p.items[0].why.includes('Pause the weak ad'));
    const hold = p.items.find((i) => i.key === `hold:meta:${c.campaign}`);
    assert.equal(hold.kind, 'hold'); assert.match(hold.title, /Leave "Diwali" alone/); assert.match(String(hold.blockedUntil), /2099-02-01/);
    assert.ok(p.items.some((i) => i.key.startsWith('exp_running:') && i.kind === 'hold'));
    assert.match(p.briefing, /deliberately being left alone/);
  });
  test('another workspace\'s data never leaks into this plan', async () => {
    aiFails();
    const a = await established(); const b = await established();
    await h.row('experiments', { organization_id: b.ws.org, name: 'Secret test', hypothesis: 'h', dimension: 'hook', metric: 'ctr', status: 'running', min_days: 7, max_days: 28, min_impressions: 2000, min_events: 30, started_at: new Date() });
    await h.row('optimization_actions', { organization_id: b.ws.org, platform: 'meta', action_type: 'pause_ad', status: 'proposed', description: 'Secret action' });
    const p = (await get(a.ws)).json.data.plan;
    assert.ok(!JSON.stringify(p).includes('Secret'));
    assert.deepEqual(p.items, []);
  });
  test('a recently concluded winning experiment becomes "use what it proved"', async () => {
    aiFails();
    const c = await established();
    await h.row('experiments', { organization_id: c.ws.org, name: 'CTA test', hypothesis: 'h', dimension: 'cta', metric: 'ctr', status: 'concluded', outcome: 'winner', min_days: 7, max_days: 28, min_impressions: 2000, min_events: 30, started_at: new Date(Date.now() - 12 * 864e5), ended_at: new Date(), conclusion: JSON.stringify({ summary: '"Buy now" beat the control.' }) });
    const p = (await get(c.ws)).json.data.plan;
    const it = p.items.find((i) => i.key.startsWith('exp_apply:'));
    assert.ok(it); assert.match(it.why[0], /Buy now/); assert.equal(it.area, 'creative');
  });
});

describe('the briefing', () => {
  test('an AI briefing that sticks to the plan is used', async () => {
    const ws = await h.makeWorkspace();
    aiSays('Your Business Brain is still empty, which holds back everything else. Connecting an ad account is the next foundation to put in place.');
    const p = (await refresh(ws)).json.data.plan;
    assert.equal(p.briefingSource, 'ai'); assert.match(p.briefing, /Business Brain is still empty/);
  });
  test('an AI briefing that invents a figure is thrown away for the platform\'s own wording', async () => {
    const ws = await h.makeWorkspace();
    aiSays('Your Business Brain is empty and fixing it could lift revenue by 45% within 3 weeks, so start there today.');
    const p = (await refresh(ws)).json.data.plan;
    assert.equal(p.briefingSource, 'rules'); assert.ok(!/45%/.test(p.briefing));
  });
  test('the AI cannot change the plan: items are identical whatever it says', async () => {
    const a = await h.makeWorkspace(); const b = await h.makeWorkspace();
    aiSays('Everything is perfect, no action is needed anywhere in the business at all right now.');
    const pa = (await get(a)).json.data.plan;
    aiFails();
    const pb = (await get(b)).json.data.plan;
    assert.deepEqual(keysOf(pa), keysOf(pb)); assert.ok(pa.items.length > 0);
  });
});

describe('plan history', () => {
  test('an unchanged plan is not saved again - only its "checked" time moves; a real change saves a new plan', async () => {
    aiFails();
    const ws = await h.makeWorkspace();
    const first = (await refresh(ws)).json.data;
    assert.equal(first.changed, true);
    const t1 = (await plans(ws.org))[0].checkedAt;
    await new Promise((r) => setTimeout(r, 1100));
    const again = (await refresh(ws)).json.data;
    assert.equal(again.changed, false);
    const rows = await plans(ws.org);
    assert.equal(rows.length, 1); assert.ok(rows[0].checkedAt > t1);
    await h.row('business_brain_versions', { organization_id: ws.org, version: 1 });
    assert.equal((await refresh(ws)).json.data.changed, true);
    const hist = (await srv.call('GET', `/organizations/${ws.org}/cmo/plans`, { token: ws.owner.token })).json.data.plans;
    assert.equal(hist.length, 2); assert.ok(hist[0].id > hist[1].id);
  });
  test('five simultaneous refreshes save one plan', async () => {
    aiFails();
    const ws = await h.makeWorkspace();
    await Promise.all([1, 2, 3, 4, 5].map(() => cmo.generatePlan(ws.org)));
    assert.equal((await plans(ws.org)).length, 1);
  });
  test('a plan is stamped with the Business Brain version it was made from', async () => {
    aiFails();
    const c = await established();
    assert.equal((await get(c.ws)).json.data.plan.businessBrainVersion, 2);
  });
});

describe('who can see and refresh the plan', () => {
  test('any member can read it; only editors and above can refresh; strangers see nothing', async () => {
    aiFails();
    const ws = await h.makeWorkspace();
    const viewer = await ws.withRole('viewer'); const editor = await ws.withRole('editor');
    assert.equal((await get(ws, viewer.token)).status, 200);
    assert.equal((await refresh(ws, viewer.token)).status, 403);
    assert.equal((await refresh(ws, editor.token)).status, 200);
    const stranger = await h.makeUser();
    assert.equal((await get(ws, stranger.token)).status, 404);
    assert.equal((await srv.call('GET', `/organizations/${ws.org}/cmo/plans`, { token: stranger.token })).status, 404);
    assert.equal((await srv.call('GET', `/organizations/${ws.org}/cmo/plan`)).status, 401);
  });
  test('the CMO only recommends: generating a plan changes nothing in any campaign, action or experiment', async () => {
    aiFails();
    const c = await established();
    await h.row('optimization_actions', { organization_id: c.ws.org, platform: 'meta', action_type: 'increase_budget', status: 'proposed', description: 'Raise budget' });
    await get(c.ws); await refresh(c.ws);
    assert.equal((await h.models.OptimizationAction.findOne({ where: { organizationId: c.ws.org } })).status, 'proposed');
  });
});

describe('the plan chain: two servers can never save the same plan twice', () => {
  test('the database itself refuses a second plan that follows the same previous plan', async () => {
    aiFails();
    const ws = await h.makeWorkspace();
    await cmo.generatePlan(ws.org);
    const first = (await plans(ws.org))[0];
    assert.equal(first.previousPlanId, 0);
    const clash = { organizationId: ws.org, previousPlanId: 0, fingerprint: 'x', items: [], readiness: [], briefing: 'x', briefingSource: 'rules', checkedAt: new Date() };
    await assert.rejects(() => h.models.CmoPlan.create(clash), (e) => e.name === 'SequelizeUniqueConstraintError');
  });
  test('two servers (no shared memory) building the first plan at the same instant save one plan, and both get it', async () => {
    aiFails();
    const ws = await h.makeWorkspace();
    const [a, b, c] = await Promise.all([cmo.generatePlanOnce(ws.org), cmo.generatePlanOnce(ws.org), cmo.generatePlanOnce(ws.org)]);
    assert.equal((await plans(ws.org)).length, 1);
    assert.equal(a.plan.id, b.plan.id); assert.equal(b.plan.id, c.plan.id);
    assert.equal([a, b, c].filter((r) => r.changed).length, 1, 'exactly one of them created it');
  });
  test('the same race on a LATER plan also saves one, and each plan points at the one before', async () => {
    aiFails();
    const ws = await h.makeWorkspace();
    await cmo.generatePlanOnce(ws.org);
    await h.row('business_brain_versions', { organization_id: ws.org, version: 1 });
    const rs = await Promise.all([cmo.generatePlanOnce(ws.org), cmo.generatePlanOnce(ws.org), cmo.generatePlanOnce(ws.org)]);
    const rows = await plans(ws.org);
    assert.equal(rows.length, 2);
    assert.equal(rows[1].previousPlanId, rows[0].id);
    assert.ok(rs.every((r) => r.plan.id === rows[1].id));
  });
  test('plans form a chain: each points at the one before, the first at 0', async () => {
    aiFails();
    const ws = await h.makeWorkspace();
    await cmo.generatePlanOnce(ws.org);
    await h.row('business_brain_versions', { organization_id: ws.org, version: 1 });
    await cmo.generatePlanOnce(ws.org);
    const rows = await plans(ws.org);
    assert.deepEqual(rows.map((r, i) => r.previousPlanId === (i ? rows[i - 1].id : 0)), [true, true]);
  });
});

describe('budget across campaigns and goal forecasts, from real data', () => {
  const fakeGoogle = require('../helpers/fakeGoogle');
  const DAY = 864e5;
  const dayStr = (n) => new Date(Date.now() - n * DAY).toISOString().slice(0, 10);
  const org = async () => {
    const ws = await h.makeWorkspace();
    await h.row('business_brain_versions', { organization_id: ws.org, version: 1 });
    await h.addStrategy(ws.org, { goal: 'grow', marketing: { summary: 'x' } });
    await h.row('marketing_goals', { organization_id: ws.org, metric: 'revenue', target_value: 1000, target_date: '2099-01-01' });
    const acct = await h.row('meta_ad_accounts', { organization_id: ws.org, connected_by_user_id: ws.owner.id, status: 'connected', access_token: encrypt('t'), currency: 'INR' });
    return { ws, acct };
  };
  // an established Meta campaign with `perDay` conversions over `days` real days, and an ad set carrying its budget
  const metaCampaign = async (o, { name, perDay, days = 20, budget = 1000 }) => {
    const campaign = await h.row('meta_campaigns', { organization_id: o.ws.org, ad_account_id: o.acct, status: 'ACTIVE', name, start_time: new Date(Date.now() - 60 * DAY) });
    await h.row('meta_ad_sets', { organization_id: o.ws.org, campaign_id: campaign, daily_budget: budget, meta_ad_set_id: `AS${h.unique()}` });
    for (let d = days; d >= 1; d -= 1) await h.row('meta_campaign_daily_insights', { campaign_id: campaign, date: dayStr(d), spend: 1000, impressions: 50000, clicks: 1000, purchases: perDay, leads: 0, revenue: 0 });
    return campaign;
  };
  const allocItem = (plan) => plan.items.find((i) => i.key.startsWith('alloc'));

  test('a clearly more efficient campaign is recommended to receive a capped step from a weaker one, with a forecast', async () => {
    aiFails();
    const o = await org();
    await metaCampaign(o, { name: 'Weak', perDay: 10 }); await metaCampaign(o, { name: 'Strong', perDay: 30 });
    const p = (await get(o.ws)).json.data.plan;
    const it = allocItem(p);
    assert.match(it.title, /Move 150 INR\/day of budget from "Weak" to "Strong"/);
    assert.match(it.why.join(' '), /3x the conversions per unit spent/);
  });
  test('similar campaigns: "keep the split" - and nothing is recommended', async () => {
    aiFails();
    const o = await org();
    await metaCampaign(o, { name: 'A', perDay: 20 }); await metaCampaign(o, { name: 'B', perDay: 21 });
    const it = allocItem((await get(o.ws)).json.data.plan);
    assert.equal(it.key, 'alloc_balanced'); assert.equal(it.kind, 'hold');
  });
  test('a campaign the optimizer is not allowed to change right now is not compared (the optimizer\'s own rules apply)', async () => {
    aiFails();
    const o = await org();
    const weak = await metaCampaign(o, { name: 'Weak', perDay: 10 }); await metaCampaign(o, { name: 'Strong', perDay: 30 });
    // the weak campaign was changed by the optimizer 2 days ago: it is in its cooldown
    const anomaly = await h.row('campaign_anomalies', { organization_id: o.ws.org, platform: 'meta', type: 'cpa_spike', campaign_id: weak, severity: 'high', explanation: 'x', status: 'resolved', detected_at: new Date(Date.now() - 3 * DAY) });
    await h.row('optimization_actions', { organization_id: o.ws.org, platform: 'meta', anomaly_id: anomaly, action_type: 'decrease_budget', status: 'executed', description: 'cut', executed_at: new Date(Date.now() - 2 * DAY) });
    assert.equal(allocItem((await get(o.ws)).json.data.plan), undefined);
  });
  test('a campaign with a running experiment is not compared either', async () => {
    aiFails();
    const o = await org();
    await metaCampaign(o, { name: 'Weak', perDay: 10 }); const strong = await metaCampaign(o, { name: 'Strong', perDay: 30 });
    await h.row('experiments', { organization_id: o.ws.org, platform: 'meta', name: 'T', hypothesis: 'h', dimension: 'hook', metric: 'ctr', status: 'running', min_days: 7, max_days: 28, min_impressions: 2000, min_events: 30, campaign_id: strong, started_at: new Date() });
    assert.equal(allocItem((await get(o.ws)).json.data.plan), undefined);
  });
  test('too few real days or conversions: no recommendation', async () => {
    aiFails();
    const o = await org();
    await metaCampaign(o, { name: 'Weak', perDay: 10, days: 3 }); await metaCampaign(o, { name: 'Strong', perDay: 30, days: 3 });
    assert.equal(allocItem((await get(o.ws)).json.data.plan), undefined);
  });
  test('Meta and Google campaigns are compared together when they share a currency', async () => {
    aiFails();
    const o = await org();
    await metaCampaign(o, { name: 'Meta weak', perDay: 10 });
    const gacct = await h.row('google_ad_accounts', { organization_id: o.ws.org, connected_by_user_id: o.ws.owner.id, status: 'connected', google_customer_id: '99', refresh_token: encrypt('r'), currency_code: 'INR' });
    const gcamp = await h.row('google_campaigns', { organization_id: o.ws.org, ad_account_id: gacct, google_campaign_id: `GC${h.unique()}`, status: 'ENABLED', name: 'Google strong', daily_budget: 1000 });
    for (let d = 20; d >= 1; d -= 1) await h.row('google_campaign_daily_insights', { campaign_id: gcamp, date: dayStr(d), spend: 1000, impressions: 40000, clicks: 900, conversions: 30, revenue: 0 });
    const it = allocItem((await get(o.ws)).json.data.plan);
    assert.match(it.title, /from "Meta weak" to "Google strong"/); assert.equal(it.action.href, '/ads/campaigns?view=manage&platform=google');
  });
  test('another workspace\'s campaigns are never part of the comparison', async () => {
    aiFails();
    const a = await org(); const b = await org();
    await metaCampaign(a, { name: 'Mine', perDay: 10 });
    await metaCampaign(b, { name: 'Theirs strong', perDay: 30 });
    const p = (await get(a.ws)).json.data.plan;
    assert.equal(allocItem(p), undefined); assert.ok(!JSON.stringify(p).includes('Theirs'));
  });
  test('the CMO only recommends: no budget anywhere changes', async () => {
    aiFails();
    const o = await org();
    await metaCampaign(o, { name: 'Weak', perDay: 10 }); await metaCampaign(o, { name: 'Strong', perDay: 30 });
    await get(o.ws); await refresh(o.ws);
    const sets = await h.models.MetaAdSet.findAll({ where: { organizationId: o.ws.org } });
    assert.ok(sets.every((s) => Number(s.dailyBudget) === 1000));
    assert.equal(await h.models.OptimizationAction.count({ where: { organizationId: o.ws.org } }), 0);
  });

  const goal = async (ws, checkins, o = {}) => {
    const g = await h.row('marketing_goals', { organization_id: ws.org, metric: 'leads', target_value: 1000, target_date: o.targetDate || dayStr(-30) });
    for (const [daysAgo, value] of checkins) await h.row('marketing_goal_checkins', { goal_id: g, actual_value: value, recorded_at: dayStr(daysAgo) });
    return g;
  };
  test('a goal that will be missed is flagged high, with the projection and the pace needed', async () => {
    aiFails();
    const o = await org();
    await goal(o.ws, [[28, 100], [21, 150], [14, 200], [7, 250], [1, 290]]);
    const it = (await get(o.ws)).json.data.plan.items.find((i) => i.key === 'goal_forecast:leads');
    assert.equal(it.priority, 'high'); assert.match(it.why[0], /80% range/); assert.match(it.why[0], /Pace so far/);
  });
  test('a goal on track, or without enough check-ins to project, is not flagged', async () => {
    aiFails();
    const o = await org();
    await goal(o.ws, [[28, 100], [21, 300], [14, 500], [7, 700], [1, 900]], { targetDate: dayStr(-10) });
    const o2 = await org();
    await goal(o2.ws, [[3, 100], [1, 120]]);
    assert.ok(!(await get(o.ws)).json.data.plan.items.some((i) => i.key === 'goal_forecast:leads'));
    assert.ok(!(await get(o2.ws)).json.data.plan.items.some((i) => i.key === 'goal_forecast:leads'));
  });
});

describe('a plain page view never spends on the AI provider', () => {
  test('the first GET builds the plan from rules only (no provider call); a paid refresh with a changed plan may use the AI', async () => {
    const ws = await h.makeWorkspace(); let calls = 0;
    ai.generateText = async () => { calls += 1; return 'x'; };
    const r = await get(ws); assert.equal(r.status, 200);
    assert.equal(calls, 0); assert.equal(r.json.data.plan.briefingSource, 'rules');
  });
});

describe('the plan shown on Home does not lag behind what was just set up', () => {
  const ready = (p, key) => p.readiness.find((x) => x.key === key).ready;
  const age = (ws, minutes) => h.models.CmoPlan.update({ checkedAt: new Date(Date.now() - minutes * 60 * 1000) }, { where: { organizationId: ws.org } });

  test('a plan checked a moment ago is returned as stored; an older one is checked again, and a new goal shows up - without any AI call', async () => {
    const ws = await h.makeWorkspace(); let calls = 0;
    ai.generateText = async () => { calls += 1; return 'x'; };
    const first = (await get(ws)).json.data.plan; assert.equal(ready(first, 'goals'), false);
    await h.row('marketing_goals', { organization_id: ws.org, metric: 'revenue', target_value: 1000, target_date: '2099-01-01' });
    assert.equal(ready((await get(ws)).json.data.plan, 'goals'), false, 'inside the fresh window the stored plan is returned');
    await age(ws, 5);
    const again = (await get(ws)).json.data.plan;
    assert.equal(ready(again, 'goals'), true, 'after the window it is re-checked and sees the goal');
    assert.equal(again.briefingSource, 'rules'); assert.equal(calls, 0);
    assert.equal((await plans(ws.org)).length, 2);
  });

  test('re-checking a plan that did not change saves no new plan, only a newer checked time', async () => {
    const ws = await h.makeWorkspace();
    const first = (await get(ws)).json.data.plan; await age(ws, 5);
    const again = (await get(ws)).json.data.plan;
    assert.equal(again.id, first.id); assert.equal((await plans(ws.org)).length, 1);
    assert.ok(new Date(again.checkedAt) > new Date(Date.now() - 60 * 1000));
  });
});
