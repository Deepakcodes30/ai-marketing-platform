const h = require('../helpers/db');
const fake = require('../helpers/fakeMeta');
const { start } = require('../helpers/http');
const axios = require('axios');
const { test, describe, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const svc = require('../../src/services/experiment.service');
const gates = require('../../src/services/optimizationGate.service');
const { evaluateCampaign } = require('../../src/services/anomalyDetection.service');
const exec = require('../../src/services/optimizationExecution.service');
const settings = require('../../src/services/optimization.service');
const { encrypt } = require('../../src/utils/tokenEncryption.util');

let srv; let meta; let restoreGet;
before(async () => { srv = await start(); });
after(async () => { await srv.close(); await h.sequelize.close(); });
afterEach(() => { if (restoreGet) restoreGet(); restoreGet = null; if (meta) meta.restore(); meta = null; });

const DAY = 86400000;
// A workspace with a live Meta campaign, one ad set and `n` ads. `insights` maps a meta ad id to what Meta will report for it.
const setup = async ({ n = 2 } = {}) => {
  const ws = await h.makeWorkspace();
  const acct = await h.row('meta_ad_accounts', { organization_id: ws.org, connected_by_user_id: ws.owner.id, status: 'connected', access_token: encrypt('tok') });
  const campaign = await h.row('meta_campaigns', { organization_id: ws.org, ad_account_id: acct, status: 'ACTIVE' });
  const adSet = await h.row('meta_ad_sets', { organization_id: ws.org, campaign_id: campaign, daily_budget: 20, meta_ad_set_id: `AS${h.unique()}` });
  const ads = [];
  for (let i = 0; i < n; i += 1) ads.push(await h.row('meta_ads', { organization_id: ws.org, ad_set_id: adSet, meta_ad_id: `AD${h.unique()}`, status: 'ACTIVE' }));
  const metaIds = {};
  for (const id of ads) metaIds[id] = (await h.models.MetaAd.findByPk(id)).metaAdId;
  meta = fake.create();
  return { ws, acct, campaign, adSet, ads, metaIds };
};
// Meta's answer for each ad: { ad id (local): { impressions, clicks, conversions, spend } | 'fail' }
const reportInsights = (ctx, byLocalId) => {
  const real = axios.get;
  const metaToLocal = Object.fromEntries(Object.entries(ctx.metaIds).map(([local, m]) => [m, Number(local)]));
  const calls = [];
  const wrapped = async (url, opts = {}) => {
    const m = String(url).match(/\/([^/]+)\/insights$/);
    if (m && metaToLocal[m[1]] !== undefined) {
      calls.push({ metaAdId: m[1], params: opts.params });
      const d = byLocalId[metaToLocal[m[1]]];
      if (d === 'fail') throw new Error('Meta is down');
      if (!d) return { data: { data: [] } };
      return { data: { data: [{ impressions: String(d.impressions), clicks: String(d.clicks), spend: String(d.spend ?? 50), actions: d.conversions ? [{ action_type: 'purchase', value: String(d.conversions) }] : [] }] } };
    }
    return real(url, opts);
  };
  axios.get = wrapped;
  restoreGet = () => { axios.get = real; };
  return calls;
};
const create = (ctx, extra = {}) => svc.createExperiment(ctx.ws.org, ctx.ws.owner.id, {
  name: 'Hook test', hypothesis: 'A question hook gets more clicks than a statement', dimension: 'hook', metric: 'ctr',
  variants: [{ label: 'Statement', value: 'statement', adId: ctx.ads[0] }, { label: 'Question', value: 'question', adId: ctx.ads[1] }], ...extra,
});
const backdate = (id, days) => h.models.Experiment.update({ startedAt: new Date(Date.now() - days * DAY) }, { where: { id } });
const learnings = (org) => h.models.MarketingLearning.findAll({ where: { organizationId: org, source: 'experiment' }, order: [['id', 'ASC']] });

describe('creating an experiment', () => {
  test('a valid experiment is a draft with a control, defaults for the evidence it needs, and the campaign it belongs to', async () => {
    const c = await setup(); const e = await create(c);
    assert.equal(e.status, 'draft'); assert.equal(e.campaignId, c.campaign);
    assert.deepEqual(e.variants.map((v) => [v.position, v.isControl, v.value]), [[0, true, 'statement'], [1, false, 'question']]);
    assert.equal(e.minDays, 7); assert.equal(e.maxDays, 28); assert.equal(e.minImpressions, 2000); assert.equal(e.minEvents, 30);
  });
  test('variants must be different ads in the SAME ad set - otherwise the test is not fair', async () => {
    const c = await setup();
    const other = await h.row('meta_ad_sets', { organization_id: c.ws.org, campaign_id: c.campaign, daily_budget: 20, meta_ad_set_id: `AS${h.unique()}` });
    const stray = await h.row('meta_ads', { organization_id: c.ws.org, ad_set_id: other, meta_ad_id: `AD${h.unique()}`, status: 'ACTIVE' });
    await assert.rejects(() => create(c, { variants: [{ value: 'a', adId: c.ads[0] }, { value: 'b', adId: stray }] }), (e) => e.statusCode === 400 && /same ad set/.test(e.message));
    await assert.rejects(() => create(c, { variants: [{ value: 'a', adId: c.ads[0] }, { value: 'b', adId: c.ads[0] }] }), (e) => e.statusCode === 400);
  });
  test('two variants with the same value, an unknown metric, or too few variants are refused', async () => {
    const c = await setup();
    await assert.rejects(() => create(c, { variants: [{ value: 'Same', adId: c.ads[0] }, { value: 'same', adId: c.ads[1] }] }), (e) => e.statusCode === 400);
    await assert.rejects(() => create(c, { metric: 'roas' }), (e) => e.statusCode === 400);
    await assert.rejects(() => create(c, { variants: [{ value: 'a', adId: c.ads[0] }] }), (e) => e.statusCode === 400);
  });
  test('the evidence required cannot be set below a floor, and the end cannot come before the minimum', async () => {
    const c = await setup();
    await assert.rejects(() => create(c, { minImpressions: 10 }), (e) => e.statusCode === 400);
    await assert.rejects(() => create(c, { minEvents: 2 }), (e) => e.statusCode === 400);
    await assert.rejects(() => create(c, { minDays: 1 }), (e) => e.statusCode === 400);
    await assert.rejects(() => create(c, { minDays: 10, maxDays: 8 }), (e) => e.statusCode === 400);
  });
  test('chosen limits are kept (and shown on the experiment), and the list tells the screen the defaults and the lowest allowed values', async () => {
    const c = await setup();
    const e = await create(c, { minDays: 10, maxDays: 40, minImpressions: 5000, minEvents: 80 });
    assert.deepEqual([e.minDays, e.maxDays, e.minImpressions, e.minEvents], [10, 40, 5000, 80]);
    const l = await svc.listExperiments(c.ws.org, c.ws.owner.id);
    assert.deepEqual(l.limits, { minDaysFloor: 3, maxDaysCeiling: 60, minImpressionsFloor: 500, minEventsFloor: 10 });
    assert.equal(l.defaults.ctr.minEvents, 30); assert.equal(l.defaults.cvr.minEvents, 20);
  });
  test('only the limit that is set changes - the others keep the default for the deciding metric', async () => {
    const c = await setup(); const e = await create(c, { maxDays: 14 });
    assert.deepEqual([e.minDays, e.maxDays, e.minImpressions, e.minEvents], [7, 14, 2000, 30]);
  });
  test('a longest wait above the ceiling is refused', async () => {
    const c = await setup();
    await assert.rejects(() => create(c, { maxDays: 61 }), (e) => e.statusCode === 400);
  });
  test('an ad cannot be in two unfinished experiments, and an ad from another workspace is not found', async () => {
    const c = await setup(); await create(c);
    await assert.rejects(() => create(c, { name: 'Again' }), (e) => e.statusCode === 409);
    const o = await setup();
    await assert.rejects(() => svc.createExperiment(o.ws.org, o.ws.owner.id, { name: 'x', hypothesis: 'y', dimension: 'hook', metric: 'ctr', variants: [{ value: 'a', adId: c.ads[0] }, { value: 'b', adId: o.ads[0] }] }), (e) => e.statusCode === 404);
  });
  test('viewers cannot create, start or stop; members can read; strangers see nothing', async () => {
    const c = await setup(); const e = await create(c);
    const viewer = await c.ws.withRole('viewer');
    const body = { name: 'n', hypothesis: 'h', dimension: 'hook', metric: 'ctr', variants: [{ value: 'a', adId: c.ads[0] }, { value: 'b', adId: c.ads[1] }] };
    assert.equal((await srv.call('POST', `/organizations/${c.ws.org}/experiments`, { token: viewer.token, body })).status, 403);
    assert.equal((await srv.call('POST', `/organizations/${c.ws.org}/experiments/${e.id}/start`, { token: viewer.token })).status, 403);
    assert.equal((await srv.call('POST', `/organizations/${c.ws.org}/experiments/${e.id}/stop`, { token: viewer.token })).status, 403);
    const read = await srv.call('GET', `/organizations/${c.ws.org}/experiments`, { token: viewer.token });
    assert.equal(read.status, 200); assert.equal(read.json.data.experiments.length, 1);
    const stranger = await h.makeUser();
    assert.equal((await srv.call('GET', `/organizations/${c.ws.org}/experiments/${e.id}`, { token: stranger.token })).status, 404);
    const other = await setup();
    assert.equal((await srv.call('GET', `/organizations/${other.ws.org}/experiments/${e.id}`, { token: other.ws.owner.token })).status, 404);
  });
  test('over HTTP: create, start, read back', async () => {
    const c = await setup();
    const body = { name: 'n', hypothesis: 'h', dimension: 'cta', metric: 'ctr', variants: [{ value: 'a', adId: c.ads[0] }, { value: 'b', adId: c.ads[1] }] };
    const made = await srv.call('POST', `/organizations/${c.ws.org}/experiments`, { token: c.ws.owner.token, body });
    assert.equal(made.status, 201);
    const id = made.json.data.experiment.id;
    assert.equal((await srv.call('POST', `/organizations/${c.ws.org}/experiments/${id}/start`, { token: c.ws.owner.token })).json.data.experiment.status, 'running');
  });
});

describe('running an experiment', () => {
  test('only one experiment runs in a campaign at a time, and a draft starts only once', async () => {
    const c = await setup({ n: 4 });
    const a = await create(c);
    const b = await create(c, { name: 'Second', variants: [{ value: 'x', adId: c.ads[2] }, { value: 'y', adId: c.ads[3] }] });
    await svc.startExperiment(c.ws.org, c.ws.owner.id, a.id);
    await assert.rejects(() => svc.startExperiment(c.ws.org, c.ws.owner.id, b.id), (e) => e.statusCode === 409 && /already running/.test(e.message));
    await assert.rejects(() => svc.startExperiment(c.ws.org, c.ws.owner.id, a.id), (e) => e.statusCode === 409);
  });
  test('measurements cover the experiment\'s own window, read from Meta by date', async () => {
    const c = await setup(); const e = await create(c); await svc.startExperiment(c.ws.org, c.ws.owner.id, e.id);
    const calls = reportInsights(c, { [c.ads[0]]: { impressions: 500, clicks: 5 }, [c.ads[1]]: { impressions: 500, clicks: 6 } });
    await svc.evaluateOne(c.ws.org, c.ws.owner.id, e.id);
    assert.equal(calls.length, 2);
    const range = JSON.parse(calls[0].params.time_range);
    assert.equal(range.since, new Date().toISOString().slice(0, 10)); assert.equal(range.until, range.since);
    assert.equal((await h.models.ExperimentMeasurement.count({ where: { experimentId: e.id } })), 2);
  });
  test('too little data: it keeps running and says exactly what is missing', async () => {
    const c = await setup(); const e = await create(c); await svc.startExperiment(c.ws.org, c.ws.owner.id, e.id);
    reportInsights(c, { [c.ads[0]]: { impressions: 500, clicks: 5 }, [c.ads[1]]: { impressions: 500, clicks: 30 } });
    const r = await svc.evaluateOne(c.ws.org, c.ws.owner.id, e.id);
    assert.equal(r.status, 'running'); assert.equal(r.evaluation.state, 'running'); assert.match(r.evaluation.summary, /Still gathering evidence/);
    assert.equal((await learnings(c.ws.org)).length, 0);
  });
  test('a clear winner with enough evidence concludes the experiment and writes learnings into the ledger', async () => {
    const c = await setup(); const e = await create(c); await svc.startExperiment(c.ws.org, c.ws.owner.id, e.id); await backdate(e.id, 10);
    reportInsights(c, { [c.ads[0]]: { impressions: 10000, clicks: 200 }, [c.ads[1]]: { impressions: 10000, clicks: 320 } });
    const r = await svc.evaluateOne(c.ws.org, c.ws.owner.id, e.id);
    assert.equal(r.status, 'concluded'); assert.equal(r.outcome, 'winner'); assert.equal(r.winnerVariantId, r.variants[1].id); assert.ok(r.endedAt);
    const ls = await learnings(c.ws.org);
    assert.deepEqual(ls.map((l) => [l.kind, l.value, l.dimension, l.status]).sort(), [['FAILED', 'statement', 'hook', 'supported'], ['WORKED', 'question', 'hook', 'supported']]);
    assert.match(ls.find((l) => l.kind === 'WORKED').claim, /controlled test/);
  });
  test('the same learning from a later, independent experiment replicates it instead of duplicating it', async () => {
    const c = await setup(); const e = await create(c); await svc.startExperiment(c.ws.org, c.ws.owner.id, e.id); await backdate(e.id, 10);
    reportInsights(c, { [c.ads[0]]: { impressions: 10000, clicks: 200 }, [c.ads[1]]: { impressions: 10000, clicks: 320 } });
    await svc.evaluateOne(c.ws.org, c.ws.owner.id, e.id);
    await h.sequelize.query('UPDATE marketing_learnings SET last_basis_key = ? WHERE organization_id = ?', { replacements: [new Date(Date.now() - 40 * DAY).toISOString(), c.ws.org] });
    const again = await svc.observationsFrom({ id: 99, name: 'Second', dimension: 'hook', metric: 'ctr' }, require('../../src/services/experimentStats').evaluate({ metric: 'ctr', startedAt: new Date(Date.now() - 10 * DAY), minDays: 7, maxDays: 28, minImpressions: 2000, minEvents: 30, variants: [{ id: 1, label: 'Statement', value: 'statement', isControl: true, impressions: 10000, clicks: 200, conversions: 0, spend: 1 }, { id: 2, label: 'Question', value: 'question', isControl: false, impressions: 10000, clicks: 330, conversions: 0, spend: 1 }] }));
    await require('../../src/services/learning.service').foldObservations(c.ws.org, again);
    const ls = await learnings(c.ws.org);
    assert.equal(ls.length, 2);
    assert.equal(ls.find((l) => l.kind === 'WORKED').observations, 2);
  });
  test('an inconclusive result at the planned end teaches nothing', async () => {
    const c = await setup(); const e = await create(c); await svc.startExperiment(c.ws.org, c.ws.owner.id, e.id); await backdate(e.id, 29);
    reportInsights(c, { [c.ads[0]]: { impressions: 10000, clicks: 200 }, [c.ads[1]]: { impressions: 10000, clicks: 204 } });
    const r = await svc.evaluateOne(c.ws.org, c.ws.owner.id, e.id);
    assert.equal(r.status, 'concluded'); assert.equal(r.outcome, 'inconclusive'); assert.equal(r.winnerVariantId, null);
    assert.equal((await learnings(c.ws.org)).length, 0);
  });
  test('if Meta cannot report one variant, nothing is stored and nothing is judged on a lopsided picture', async () => {
    const c = await setup(); const e = await create(c); await svc.startExperiment(c.ws.org, c.ws.owner.id, e.id); await backdate(e.id, 10);
    reportInsights(c, { [c.ads[0]]: { impressions: 10000, clicks: 200 }, [c.ads[1]]: 'fail' });
    await assert.rejects(() => svc.evaluateOne(c.ws.org, c.ws.owner.id, e.id));
    assert.equal((await h.models.ExperimentMeasurement.count({ where: { experimentId: e.id } })), 0);
    assert.equal((await h.models.Experiment.findByPk(e.id)).status, 'running');
  });
  test('the scheduler path survives one broken experiment and still evaluates the others', async () => {
    const a = await setup(); const b = await setup();
    const ea = await create(a); const eb = await create(b);
    await svc.startExperiment(a.ws.org, a.ws.owner.id, ea.id); await svc.startExperiment(b.ws.org, b.ws.owner.id, eb.id);
    await backdate(ea.id, 10); await backdate(eb.id, 10);
    reportInsights({ metaIds: { ...a.metaIds, ...b.metaIds } }, { [a.ads[0]]: 'fail', [a.ads[1]]: 'fail', [b.ads[0]]: { impressions: 10000, clicks: 200 }, [b.ads[1]]: { impressions: 10000, clicks: 320 } });
    const ra = await svc.evaluateRunning(a.ws.org);
    assert.deepEqual(ra, { evaluated: 0, concluded: 0, failed: 1 });
    const rb = await svc.evaluateRunning(b.ws.org);
    assert.deepEqual(rb, { evaluated: 1, concluded: 1, failed: 0 });
  });
  test('five evaluations at the same instant conclude once and record one set of learnings', async () => {
    const c = await setup(); const e = await create(c); await svc.startExperiment(c.ws.org, c.ws.owner.id, e.id); await backdate(e.id, 10);
    reportInsights(c, { [c.ads[0]]: { impressions: 10000, clicks: 200 }, [c.ads[1]]: { impressions: 10000, clicks: 320 } });
    const learningSvc = require('../../src/services/learning.service');
    const realFold = learningSvc.foldObservations; let folds = 0;
    learningSvc.foldObservations = async (...a) => { folds += 1; return realFold(...a); };
    try { await Promise.allSettled([1, 2, 3, 4, 5].map(() => svc.evaluateOne(c.ws.org, c.ws.owner.id, e.id))); } finally { learningSvc.foldObservations = realFold; }
    assert.equal(folds, 1, 'the conclusion is claimed once');
    const ls = await learnings(c.ws.org);
    assert.equal(ls.length, 2);
    assert.ok(ls.every((l) => l.observations === 1), 'one conclusion, one observation each');
  });
  test('a stopped experiment teaches nothing and frees the campaign', async () => {
    const c = await setup(); const e = await create(c); await svc.startExperiment(c.ws.org, c.ws.owner.id, e.id);
    const s = await svc.stopExperiment(c.ws.org, c.ws.owner.id, e.id);
    assert.equal(s.status, 'stopped'); assert.equal((await learnings(c.ws.org)).length, 0);
    assert.equal(await svc.runningForMetaCampaign(c.campaign), null);
    await assert.rejects(() => svc.stopExperiment(c.ws.org, c.ws.owner.id, e.id), (er) => er.statusCode === 409);
  });
});

describe('the optimizer leaves a campaign alone while an experiment runs in it', () => {
  const establish = async (c) => {
    for (let d = 20; d >= 1; d -= 1) await h.row('meta_campaign_insights', { campaign_id: c.campaign, spend: 400, impressions: 20000, clicks: d > 10 ? 400 : 240, ctr: 2, cpm: 20, frequency: 1.5, conversions: 20, revenue: 1600, synced_at: new Date(Date.now() - d * DAY) });
    await h.mirrorDaily(c.campaign);
  };
  const gateFor = async (c, action) => {
    const campaign = await h.models.MetaCampaign.findByPk(c.campaign);
    const evaluated = await evaluateCampaign(campaign, 'meta');
    return gates.gateForCampaign({ campaign, platform: 'meta', action, anomalyType: 'ctr_drop', evaluation: evaluated.evaluation });
  };
  test('the gate is "observing" with the experiment as the reason, until it ends', async () => {
    const c = await setup(); await establish(c);
    assert.equal((await gateFor(c, 'increase_budget')).allowed, true, 'an established campaign is free to change');
    const e = await create(c); await svc.startExperiment(c.ws.org, c.ws.owner.id, e.id);
    const g = await gateFor(c, 'increase_budget');
    assert.equal(g.state, 'observing'); assert.equal(g.allowed, false); assert.match(g.summary, /Hook test/); assert.equal(g.experiment.id, e.id);
    assert.equal((await gateFor(c, 'investigate_tracking')).allowed, true, 'looking at tracking changes nothing, so it is never held');
    await svc.stopExperiment(c.ws.org, c.ws.owner.id, e.id);
    assert.equal((await gateFor(c, 'increase_budget')).allowed, true);
  });
  test('an autonomous "AI executes" budget increase is NOT sent to Meta while an experiment runs - and is after it ends', async () => {
    const c = await setup(); await establish(c);
    await settings.updateSetting(c.ws.org, c.ws.owner.id, 'increase_budget', 'ai_executes');
    const e = await create(c); await svc.startExperiment(c.ws.org, c.ws.owner.id, e.id);
    await h.row('campaign_anomalies', { organization_id: c.ws.org, platform: 'meta', type: 'ctr_drop', campaign_id: c.campaign, severity: 'high', explanation: 'x', status: 'active', detected_at: new Date(), recommendation_text: 'raise it', recommended_action: 'increase_budget', target_ad_id: c.ads[0] });
    await exec.processAllForAutomation();
    const posts = () => meta.state.posts.filter((p) => p.params && p.params.daily_budget !== undefined);
    assert.equal(posts().length, 0, 'nothing may change mid-test');
    assert.equal(Number((await h.models.MetaAdSet.findByPk(c.adSet)).dailyBudget), 20);
    // the recommendation written before the gate closed is cleared, to be made again from fresh data - it is never executed late
    const stale = await h.models.CampaignAnomaly.findOne({ where: { organizationId: c.ws.org } });
    assert.equal(stale.recommendedAction, null); assert.equal(stale.recommendationDetail.held.stage, 'before_execute');
    await svc.stopExperiment(c.ws.org, c.ws.owner.id, e.id);
    await h.row('campaign_anomalies', { organization_id: c.ws.org, platform: 'meta', type: 'ctr_drop', campaign_id: c.campaign, severity: 'high', explanation: 'x', status: 'active', detected_at: new Date(), recommendation_text: 'raise it', recommended_action: 'increase_budget', target_ad_id: c.ads[0] });
    await exec.processAllForAutomation();
    assert.equal(posts().length, 1, 'once the experiment is over a fresh recommendation goes through');
  });
  test('an experiment in one campaign does not hold another campaign', async () => {
    const c = await setup(); const e = await create(c); await svc.startExperiment(c.ws.org, c.ws.owner.id, e.id);
    const o = await setup(); await establish(o);
    assert.equal((await gateFor(o, 'increase_budget')).allowed, true);
  });
});

describe('what a finished experiment does to the next campaign', () => {
  const conclude = async (c) => {
    const e = await create(c); await svc.startExperiment(c.ws.org, c.ws.owner.id, e.id); await backdate(e.id, 10);
    reportInsights(c, { [c.ads[0]]: { impressions: 10000, clicks: 200 }, [c.ads[1]]: { impressions: 10000, clicks: 320 } });
    await svc.evaluateOne(c.ws.org, c.ws.owner.id, e.id);
    return e;
  };
  const learning = require('../../src/services/learning.service');
  test('the next campaign is guided by the proven result, labelled as such, and records exactly which test it followed', async () => {
    const c = await setup(); const e = await conclude(c);
    const g = await learning.getLearningContext(c.ws.org, 'meta');
    assert.match(g.text, /\[controlled test\].*question/i);
    assert.ok(g.selections.some((s) => s.source === 'experiment' && s.experimentId === e.id && s.mode === 'steer'));
    assert.ok(g.selections.some((s) => s.source === 'experiment' && s.experimentId === e.id && s.mode === 'avoid'), 'the loser is something to avoid');
    const draft = await h.row('campaign_drafts', { organization_id: c.ws.org });
    await learning.recordApplications({ organizationId: c.ws.org, platform: 'meta', targetType: 'meta_campaign_draft', targetId: draft, selections: g.selections });
    const apps = (await learning.getApplications(c.ws.org, c.ws.owner.id, { targetType: 'meta_campaign_draft', targetId: draft })).applications;
    assert.ok(apps.some((a) => a.learning.source === 'experiment' && a.learning.experimentId === e.id));
  });
  test('a generator without a draft (captions, ad copy, anomaly advice) gets the same labelled guidance', async () => {
    const c = await setup(); await conclude(c);
    assert.match(await learning.getGuidanceText(c.ws.org, 'meta'), /\[controlled test\]/);
  });
  test('an observed pattern that the test contradicts is no longer offered', async () => {
    const c = await setup();
    await h.row('marketing_learnings', { organization_id: c.ws.org, platform: 'meta', source: 'meta_dna', dimension: 'hook', value: 'statement', dedupe_key: `k${h.unique()}`, kind: 'WORKED', status: 'supported', claim: 'Statement hooks are associated with more clicks.', observations: 2, first_observed_at: new Date(), last_observed_at: new Date() });
    assert.match((await learning.getLearningContext(c.ws.org, 'meta')).text, /Statement hooks are associated/);
    await conclude(c);
    const text = (await learning.getLearningContext(c.ws.org, 'meta')).text;
    assert.ok(!/Statement hooks are associated/.test(text), 'the controlled test settled it');
    assert.match(text, /hook "statement" lost to/i);
  });
  test('suggestions: a once-seen observed lesson is offered as something to test, and disappears once a test settles it', async () => {
    const c = await setup();
    await h.row('marketing_learnings', { organization_id: c.ws.org, platform: 'meta', source: 'meta_dna', dimension: 'hook', value: 'question', dedupe_key: `k${h.unique()}`, kind: 'WORKED', status: 'hypothesis', claim: 'Question hooks are associated with more clicks.', observations: 1, first_observed_at: new Date(), last_observed_at: new Date() });
    const before = await srv.call('GET', `/organizations/${c.ws.org}/experiments/suggestions`, { token: c.ws.owner.token });
    assert.equal(before.status, 200); assert.equal(before.json.data.suggestions.length, 1); assert.equal(before.json.data.suggestions[0].value, 'question');
    await conclude(c);
    assert.equal((await srv.call('GET', `/organizations/${c.ws.org}/experiments/suggestions`, { token: c.ws.owner.token })).json.data.suggestions.length, 0);
    const stranger = await h.makeUser();
    assert.equal((await srv.call('GET', `/organizations/${c.ws.org}/experiments/suggestions`, { token: stranger.token })).status, 404);
  });
});

let googleAdSeq = 0;
const nextGoogleAdId = () => String(Date.now() % 1e9 * 100 + (googleAdSeq += 1));

describe('Google experiments', () => {
  const fakeGoogle = require('../helpers/fakeGoogle');
  let g;
  const gSetup = async ({ n = 2 } = {}) => {
    const ws = await h.makeWorkspace();
    const acct = await h.row('google_ad_accounts', { organization_id: ws.org, connected_by_user_id: ws.owner.id, status: 'connected', google_customer_id: '1234567890', refresh_token: encrypt('refresh') });
    const campaign = await h.row('google_campaigns', { organization_id: ws.org, ad_account_id: acct, google_campaign_id: `C${h.unique()}`, status: 'ENABLED', name: 'Search' });
    const group = await h.row('google_ad_groups', { organization_id: ws.org, campaign_id: campaign, google_ad_group_id: `G${h.unique()}` });
    const ads = []; const gids = {};
    for (let i = 0; i < n; i += 1) {
      const id = await h.row('google_ads', { organization_id: ws.org, ad_group_id: group, google_ad_id: nextGoogleAdId(), status: 'ENABLED' });
      ads.push(id); gids[id] = (await h.models.GoogleAd.findByPk(id)).googleAdId;
    }
    g = fakeGoogle.create();
    return { ws, acct, campaign, group, ads, gids };
  };
  afterEach(() => { if (g) g.restore(); g = null; });
  const gCreate = (c, extra = {}) => svc.createExperiment(c.ws.org, c.ws.owner.id, {
    platform: 'google', name: 'Headline test', hypothesis: 'Price in the headline gets more clicks', dimension: 'headlineTheme', metric: 'ctr',
    variants: [{ label: 'No price', value: 'benefit', adId: c.ads[0] }, { label: 'Price', value: 'price', adId: c.ads[1] }], ...extra,
  });
  const gStart = async (c, days = 10) => { const e = await gCreate(c); await svc.startExperiment(c.ws.org, c.ws.owner.id, e.id); await backdate(e.id, days); return e; };

  test('a Google experiment is a draft tied to the Google campaign, with ads from ONE ad group', async () => {
    const c = await gSetup(); const e = await gCreate(c);
    assert.equal(e.platform, 'google'); assert.equal(e.googleCampaignId, c.campaign); assert.equal(e.campaignId, null);
    assert.deepEqual(e.variants.map((v) => [v.isControl, v.metaAdId, v.googleAdId]), [[true, null, c.ads[0]], [false, null, c.ads[1]]]);
    const other = await h.row('google_ad_groups', { organization_id: c.ws.org, campaign_id: c.campaign, google_ad_group_id: `G${h.unique()}` });
    const stray = await h.row('google_ads', { organization_id: c.ws.org, ad_group_id: other, google_ad_id: nextGoogleAdId(), status: 'ENABLED' });
    await assert.rejects(() => gCreate(c, { name: 'x', variants: [{ value: 'a', adId: c.ads[0] }, { value: 'b', adId: stray }] }), (er) => er.statusCode === 400 && /same ad group/.test(er.message));
  });
  test('ads from another workspace are not found, and an ad cannot be in two unfinished experiments', async () => {
    const c = await gSetup(); await gCreate(c);
    await assert.rejects(() => gCreate(c, { name: 'again' }), (er) => er.statusCode === 409);
    const o = await gSetup();
    await assert.rejects(() => gCreate(c, { name: 'x', variants: [{ value: 'a', adId: c.ads[0] }, { value: 'b', adId: o.ads[0] }] }), (er) => er.statusCode === 404);
  });
  test('the ad-group picker lists a campaign\'s ad groups with their ads, for members of that workspace only', async () => {
    const googleAds = require('../../src/services/googleAds.service');
    const c = await gSetup();
    const groups = await googleAds.listCampaignAdGroups(c.ws.org, c.ws.owner.id, c.campaign);
    assert.equal(groups.length, 1); assert.equal(groups[0].id, c.group);
    assert.deepEqual(groups[0].ads.map((a) => a.id), c.ads);
    const o = await gSetup();
    await assert.rejects(() => googleAds.listCampaignAdGroups(o.ws.org, o.ws.owner.id, c.campaign), (er) => er.statusCode === 404);
  });
  test('results are read from Google for exactly these ads and the experiment\'s own dates, then judged', async () => {
    const c = await gSetup(); const e = await gStart(c);
    g.report(c.gids[c.ads[0]], { impressions: 10000, clicks: 200, cost: 80 });
    g.report(c.gids[c.ads[1]], { impressions: 10000, clicks: 320, cost: 90 });
    const r = await svc.evaluateOne(c.ws.org, c.ws.owner.id, e.id);
    const q = g.state.queries.find((x) => x.includes('FROM ad_group_ad'));
    assert.ok(q.includes(c.gids[c.ads[0]]) && q.includes(c.gids[c.ads[1]]));
    assert.match(q, /segments\.date BETWEEN '\d{4}-\d\d-\d\d' AND '\d{4}-\d\d-\d\d'/);
    assert.equal(r.status, 'concluded'); assert.equal(r.outcome, 'winner'); assert.equal(r.winnerVariantId, r.variants[1].id);
    const m = await h.models.ExperimentMeasurement.findOne({ where: { variantId: r.variants[0].id } });
    assert.equal(Number(m.impressions), 10000); assert.equal(Number(m.clicks), 200); assert.equal(Number(m.spend), 80);
  });
  test('a winner writes GOOGLE learnings (not Meta), and Google guidance cites the controlled test', async () => {
    const c = await gSetup(); const e = await gStart(c);
    g.report(c.gids[c.ads[0]], { impressions: 10000, clicks: 200 }); g.report(c.gids[c.ads[1]], { impressions: 10000, clicks: 320 });
    await svc.evaluateOne(c.ws.org, c.ws.owner.id, e.id);
    const ls = await learnings(c.ws.org);
    assert.deepEqual(ls.map((l) => [l.platform, l.kind, l.value]).sort(), [['google', 'FAILED', 'benefit'], ['google', 'WORKED', 'price']]);
    assert.match(ls[0].evidence.design, /same ad group/);
    const learning = require('../../src/services/learning.service');
    assert.match((await learning.getLearningContext(c.ws.org, 'google')).text, /\[controlled test\]/);
    assert.ok(!((await learning.getLearningContext(c.ws.org, 'meta')).text || '').includes('[controlled test]'), 'a Google result never steers Meta');
  });
  test('fractional Google conversions are rounded to whole events for the conversion-rate test', async () => {
    const c = await gSetup(); const e = await gCreate(c, { metric: 'cvr' }); await svc.startExperiment(c.ws.org, c.ws.owner.id, e.id); await backdate(e.id, 10);
    g.report(c.gids[c.ads[0]], { impressions: 10000, clicks: 1000, conversions: 30.4 }); g.report(c.gids[c.ads[1]], { impressions: 10000, clicks: 1000, conversions: 80.6 });
    const r = await svc.evaluateOne(c.ws.org, c.ws.owner.id, e.id);
    assert.equal(r.outcome, 'winner');
    const ms = await h.models.ExperimentMeasurement.findAll({ where: { experimentId: e.id }, order: [['id', 'ASC']] });
    assert.deepEqual(ms.map((m) => m.conversions), [30, 81]);
  });
  test('if Google fails, nothing is stored and the experiment keeps running', async () => {
    const c = await gSetup(); const e = await gStart(c);
    g.fail(c.gids[c.ads[0]]);
    await assert.rejects(() => svc.evaluateOne(c.ws.org, c.ws.owner.id, e.id));
    assert.equal(await h.models.ExperimentMeasurement.count({ where: { experimentId: e.id } }), 0);
    assert.equal((await h.models.Experiment.findByPk(e.id)).status, 'running');
  });
  test('a running Google experiment holds its Google campaign - and only that one, never a Meta campaign that shares the same number', async () => {
    const c = await gSetup(); const e = await gCreate(c); await svc.startExperiment(c.ws.org, c.ws.owner.id, e.id);
    const held = await svc.runningForCampaign('google', c.campaign);
    assert.equal(held.id, e.id);
    assert.notEqual((await svc.runningForCampaign('meta', c.campaign))?.id, e.id, 'a Meta lookup never returns a Google experiment, even when the campaign numbers match');
    const gc = await h.models.GoogleCampaign.findByPk(c.campaign);
    const gate = await gates.gateForCampaign({ campaign: gc, platform: 'google', action: 'increase_budget', anomalyType: 'ctr_drop', evaluation: { series: [], configuredBudget: 20 } });
    assert.equal(gate.state, 'observing'); assert.equal(gate.experiment.id, e.id); assert.match(gate.summary, /Headline test/);
    assert.equal((await gates.gateForCampaign({ campaign: gc, platform: 'google', action: 'investigate_tracking' })).allowed, true);
    await svc.stopExperiment(c.ws.org, c.ws.owner.id, e.id);
    assert.equal(await svc.runningForCampaign('google', c.campaign), null);
  });
  test('only one Google experiment runs per campaign', async () => {
    const c = await gSetup({ n: 4 }); const a = await gCreate(c);
    const b = await gCreate(c, { name: 'second', variants: [{ value: 'x', adId: c.ads[2] }, { value: 'y', adId: c.ads[3] }] });
    await svc.startExperiment(c.ws.org, c.ws.owner.id, a.id);
    await assert.rejects(() => svc.startExperiment(c.ws.org, c.ws.owner.id, b.id), (er) => er.statusCode === 409);
  });
  test('over HTTP a Google experiment can be created by an editor and not by a viewer', async () => {
    const c = await gSetup();
    const body = { platform: 'google', name: 'n', hypothesis: 'h', dimension: 'headlineTheme', metric: 'ctr', variants: [{ value: 'a', adId: c.ads[0] }, { value: 'b', adId: c.ads[1] }] };
    const viewer = await c.ws.withRole('viewer');
    assert.equal((await srv.call('POST', `/organizations/${c.ws.org}/experiments`, { token: viewer.token, body })).status, 403);
    assert.equal((await srv.call('POST', `/organizations/${c.ws.org}/experiments`, { token: c.ws.owner.token, body })).status, 201);
  });
  test('suggestions cover both platforms and say which', async () => {
    const c = await gSetup();
    await h.row('marketing_learnings', { organization_id: c.ws.org, platform: 'google', source: 'google_dna', dimension: 'headlineTheme', value: 'urgency', dedupe_key: `k${h.unique()}`, kind: 'WORKED', status: 'hypothesis', claim: 'Urgency headlines are associated with more clicks.', observations: 1, first_observed_at: new Date(), last_observed_at: new Date() });
    const s = (await svc.suggestExperiments(c.ws.org, c.ws.owner.id)).suggestions;
    assert.deepEqual(s.map((x) => [x.platform, x.value]), [['google', 'urgency']]);
  });
});
