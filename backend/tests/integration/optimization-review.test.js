const h = require('../helpers/db');
const fake = require('../helpers/fakeMeta');
const { start } = require('../helpers/http');
const { test, describe, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const detection = require('../../src/services/anomalyDetection.service');
const recs = require('../../src/services/anomalyRecommendation.service');
const execution = require('../../src/services/optimizationExecution.service');
const b = require('../../src/services/campaignBuilder.service');
const ai = require('../../src/services/ai');
const { encrypt } = require('../../src/utils/tokenEncryption.util');

let srv; let meta;
before(async () => { srv = await start(); });
afterEach(() => { if (meta) meta.restore(); meta = null; });
after(async () => { await srv.close(); await h.sequelize.close(); });
const realGenerate = ai.generateText;
afterEach(() => { ai.generateText = realGenerate; });

const DAY = 86400000;
// A campaign with `days` daily snapshots. The first half is the "before" half and the second the "now" half of the monitored period.
const campaignWith = async ({ days = 14, before: first = {}, now: second = {} } = {}) => {
  const ws = await h.makeWorkspace();
  const acct = await h.row('meta_ad_accounts', { organization_id: ws.org, status: 'connected', currency: 'INR', access_token: encrypt('meta-token') });
  const campaign = await h.row('meta_campaigns', { organization_id: ws.org, ad_account_id: acct, status: 'ACTIVE', name: 'Diwali' });
  const base = { spend: 100, impressions: 10000, clicks: 200, ctr: 2, cpm: 10, frequency: 1.5, conversions: 10, revenue: 400 };
  for (let i = 0; i < days; i += 1) {
    const half = i < Math.floor(days / 2) ? first : second;
    await h.row('meta_campaign_insights', { campaign_id: campaign, ...base, ...half, synced_at: new Date(Date.now() - (days - i) * DAY) });
  }
  await h.mirrorDaily(campaign);
  return { ws, campaign, acct };
};
const reviewOf = async (ctx) => h.models.CampaignOptimizationReview.findOne({ where: { organizationId: ctx.ws.org, campaignKey: `meta:${ctx.campaign}` } });
const run = (ctx) => detection.detectAndPersist(ctx.ws.org, ctx.ws.owner.id, ctx.campaign, 'meta');
const getReviews = (ctx, token = ctx.ws.owner.token) => srv.call('GET', `/organizations/${ctx.ws.org}/optimization-reviews`, { token });

describe('a campaign with nothing wrong ends in NO ACTION, with the numbers', () => {
  test('stable metrics: no anomaly, outcome no_action, every check listed as ok', async () => {
    const ctx = await campaignWith();
    await run(ctx);
    assert.equal(await h.models.CampaignAnomaly.count({ where: { organizationId: ctx.ws.org } }), 0);
    const r = await reviewOf(ctx);
    assert.equal(r.outcome, 'no_action');
    assert.equal(r.headline, 'Campaign performing normally. No optimization recommended.');
    const labels = r.checks.filter((c) => c.status === 'ok').map((c) => c.label);
    for (const l of ['CPA', 'CTR', 'Creative fatigue', 'Tracking', 'Anomalies']) assert.ok(labels.includes(l), `${l}: ${labels}`);
    assert.match(r.checks.find((c) => c.key === 'cpa').detail, /CPA stable: CPA 10\.00 to 10\.00 \(0%\)/);
  });

  test('the API shows it, so a quiet campaign is visibly checked', async () => {
    const ctx = await campaignWith();
    await run(ctx);
    const res = await getReviews(ctx);
    assert.equal(res.status, 200, res.text);
    const row = res.json.data.reviews[0];
    assert.equal(row.campaignName, 'Diwali');
    assert.equal(row.outcome, 'no_action');
    assert.deepEqual(res.json.data.summary, { no_action: 1, action_recommended: 0, observing: 0, insufficient_data: 0 });
  });

  test('"no action since" holds across re-checks and moves only when the outcome changes', async () => {
    const ctx = await campaignWith();
    await run(ctx);
    const first = (await reviewOf(ctx)).outcomeSince.getTime();
    await new Promise((r) => setTimeout(r, 1100));
    await run(ctx);
    const again = await reviewOf(ctx);
    assert.equal(again.outcomeSince.getTime(), first);
    assert.ok(again.reviewedAt.getTime() > first, 'but it was re-reviewed');
    await h.sequelize.query('UPDATE meta_campaign_insights SET conversions = 2 WHERE campaign_id = ? AND synced_at > ?', { replacements: [ctx.campaign, new Date(Date.now() - 7 * DAY)] });
    await h.mirrorDaily(ctx.campaign);
    await run(ctx);
    const changed = await reviewOf(ctx);
    assert.equal(changed.outcome, 'action_recommended');
    assert.ok(changed.outcomeSince.getTime() > first);
  });
});

describe('a campaign that cannot be judged yet is never called healthy', () => {
  test('three days of data: still inside the learning period, so it is observing - nothing flagged, nothing recommended', async () => {
    const ctx = await campaignWith({ days: 3 });
    await run(ctx);
    const r = await reviewOf(ctx);
    assert.equal(r.outcome, 'observing');
    assert.match(r.headline, /^Observing\. No changes will be recommended until \d{4}-\d\d-\d\d\./);
    assert.match(r.reason, /learning period/);
    assert.ok(!/normally/i.test(r.headline));
  });
  test('launched long ago but with almost no traffic: insufficient data, not "no action"', async () => {
    const ctx = await campaignWith({ days: 14, before: { impressions: 50, clicks: 2 }, now: { impressions: 50, clicks: 2 } });
    await h.sequelize.query('UPDATE meta_campaigns SET start_time = ? WHERE id = ?', { replacements: [new Date(Date.now() - 40 * DAY), ctx.campaign] });
    await run(ctx);
    const r = await reviewOf(ctx);
    assert.equal(r.outcome, 'insufficient_data');
    assert.match(r.reason, /impressions \d+ of 3,000/i);
  });
});

const spiked = () => ({ now: { conversions: 3 } }); // CPA roughly triples in the second half

describe('recommendations carry evidence, confidence, risk and a reason; doing nothing is a valid answer', () => {
  const everyAnomaly = (ctx) => h.models.CampaignAnomaly.findAll({ where: { organizationId: ctx.ws.org }, order: [['id', 'ASC']] });
  const answerAll = async (ctx) => { for (const a of await everyAnomaly(ctx)) await recs.generateRecommendation(ctx.ws.org, ctx.ws.owner.id, a.id); };
  const ask = (action, text = 'Do it.', reason = 'The CPA tripled.') => { ai.generateText = async () => JSON.stringify({ recommendationText: text, recommendedAction: action, reason, confidence: 'certain' }); };

  test('a recommendation has all four parts, built from real numbers', async () => {
    const ctx = await campaignWith(spiked());
    await run(ctx);
    ask('refresh_creative');
    const anomaly = await h.models.CampaignAnomaly.findOne({ where: { organizationId: ctx.ws.org } });
    await recs.generateRecommendation(ctx.ws.org, ctx.ws.owner.id, anomaly.id);
    const d = (await h.models.CampaignAnomaly.findByPk(anomaly.id)).recommendationDetail;
    assert.ok(d.evidence.some((e) => /CPA increased/.test(e)));
    assert.ok(d.evidence.some((e) => /14 days of data/.test(e)));
    assert.equal(d.reason, 'The CPA tripled.');
    assert.ok(['low', 'medium', 'high'].includes(d.confidence.level));
    assert.ok(['low', 'medium', 'high'].includes(d.risk.level));
    assert.notEqual(d.confidence.level, 'certain', 'the AI\'s own confidence is never used');
  });

  test('when the AI says no action is needed, the campaign\'s outcome becomes no_action and nothing is proposed', async () => {
    const ctx = await campaignWith(spiked());
    await run(ctx);
    assert.equal((await reviewOf(ctx)).outcome, 'action_recommended');
    ask('no_action_needed', 'Leave it: this is normal variation.');
    await answerAll(ctx);
    const r = await reviewOf(ctx);
    assert.equal(r.outcome, 'no_action');
    assert.match(r.reason, /Leave it: this is normal variation/);
    for (const a of await everyAnomaly(ctx)) assert.equal(await execution.processRecommendationForAutomation(a), null);
    assert.equal(await h.models.OptimizationAction.count({ where: { organizationId: ctx.ws.org } }), 0);
  });

  test('a real recommendation keeps the campaign at action_recommended and lists the issue in the API', async () => {
    const ctx = await campaignWith(spiked());
    await run(ctx);
    ask('refresh_creative');
    await answerAll(ctx);
    const res = await getReviews(ctx);
    const row = res.json.data.reviews[0];
    assert.equal(row.outcome, 'action_recommended');
    assert.equal(row.issues.length, (await everyAnomaly(ctx)).length);
    assert.ok(row.issues[0].recommendationDetail.evidence.length >= 2);
  });

  test('when the gate passes but confidence is still low, the optimizer proposes and a person decides, even when set to ai_executes', async () => {
    // launched long ago, but only 6 days of data are on record (the account was connected recently): enough to pass the gate, too little for high confidence
    const thin = await campaignWith({ days: 6, before: { clicks: 400, ctr: 4 }, now: { clicks: 200, ctr: 2 } });
    await h.sequelize.query('UPDATE meta_campaigns SET start_time = ? WHERE id = ?', { replacements: [new Date(Date.now() - 40 * DAY), thin.campaign] });
    await run(thin);
    await h.row('optimization_settings', { organization_id: thin.ws.org, action_type: 'pause_ad', approval_level: 'ai_executes' });
    ask('pause_ad');
    const a1 = await h.models.CampaignAnomaly.findOne({ where: { organizationId: thin.ws.org, type: 'ctr_drop' } });
    await recs.generateRecommendation(thin.ws.org, thin.ws.owner.id, a1.id);
    const fresh = await h.models.CampaignAnomaly.findByPk(a1.id);
    assert.equal(fresh.recommendedAction, 'pause_ad', JSON.stringify(fresh.recommendationDetail?.held || fresh.recommendationText));
    assert.equal(fresh.recommendationDetail.confidence.level, 'low', JSON.stringify(fresh.recommendationDetail.confidence.factors));
    const act = await execution.processRecommendationForAutomation(fresh);
    assert.equal(act.status, 'proposed');
    assert.equal(act.executedAutonomously, false);
  });

  test('with solid evidence the same setting does act', async () => {
    const solid = await campaignWith({ days: 20, now: { conversions: 3, clicks: 400 }, before: { clicks: 400, conversions: 30 } });
    await run(solid);
    await h.row('optimization_settings', { organization_id: solid.ws.org, action_type: 'refresh_creative', approval_level: 'ai_executes' });
    ask('refresh_creative');
    const a = await h.models.CampaignAnomaly.findOne({ where: { organizationId: solid.ws.org } });
    await recs.generateRecommendation(solid.ws.org, solid.ws.owner.id, a.id);
    assert.notEqual((await h.models.CampaignAnomaly.findByPk(a.id)).recommendationDetail.confidence.level, 'low');
    const act = await execution.processRecommendationForAutomation(await h.models.CampaignAnomaly.findByPk(a.id));
    assert.equal(act.executedAutonomously, true);
  });
});

describe('access', () => {
  test('a stranger cannot read another workspace\'s reviews', async () => {
    const ctx = await campaignWith();
    await run(ctx);
    const other = await h.makeWorkspace();
    const r = await getReviews(ctx, other.owner.token);
    assert.ok([403, 404].includes(r.status), String(r.status));
    assert.ok(!/Diwali/.test(r.text));
  });
  test('another workspace\'s own listing never contains this campaign', async () => {
    const ctx = await campaignWith();
    await run(ctx);
    const other = await h.makeWorkspace();
    const r = await srv.call('GET', `/organizations/${other.org}/optimization-reviews`, { token: other.owner.token });
    assert.equal(r.status, 200);
    assert.deepEqual(r.json.data.reviews, []);
  });
});

describe('every audience in a new draft is a full recommendation', () => {
  const reasoning = { objectiveWhy: 'x', audienceWhy: 'y', creativeWhy: 'z', budgetWhy: 'w', risks: [] };
  const answer = (creativeId) => JSON.stringify({
    name: 'Sale', objective: 'OUTCOME_TRAFFIC', budgetStrategy: 'ABO', decisionReasoning: reasoning,
    adSets: [{ name: 'Broad India', allocationPercent: 100, why: 'Wide reach suits a first test.', targeting: { geo_locations: { countries: ['IN'] }, age_min: 25, age_max: 45 }, placement: 'AUTOMATIC',
      ads: [{ name: 'A', headline: 'H', primaryText: 'P', description: 'D', ctaType: 'LEARN_MORE', creativeSourceType: 'creative', creativeSourceId: creativeId, hookType: 'question', angle: 'benefit_led', offer: 'none' }] }],
  });
  const gen = async (ws, basics) => {
    meta = fake.create({ eligiblePages: [basics.pagePlatformId] });
    ai.generateText = async ({ system }) => (/building a concrete/i.test(system || '') ? answer(basics.creative) : '[]');
    const d = await b.generateDraft(ws.org, ws.owner.id, { adAccountId: basics.acct, pageId: basics.page, goalDescription: 'Sell', budgetType: 'DAILY', budgetAmount: 30000, specialAdCategory: 'NONE', endDate: new Date(Date.now() + 10 * DAY).toISOString(), adsPerAdSet: 1 });
    return b.getDecisionRecord(ws.org, ws.owner.id, d.id);
  };

  test('with history in the account, the numbers are quoted from it', async () => {
    const ws = await h.makeWorkspace();
    const basics = await h.makeMetaBasics(ws.org, ws.owner.id);
    const camp = await h.row('meta_campaigns', { organization_id: ws.org, ad_account_id: basics.acct });
    const adSet = await h.row('meta_ad_sets', { organization_id: ws.org, campaign_id: camp, targeting: JSON.stringify({ geo_locations: { countries: ['IN'] } }) });
    const ad = await h.row('meta_ads', { organization_id: ws.org, ad_set_id: adSet });
    await h.row('meta_ad_insights', { ad_id: ad, spend: 10000, revenue: 32000, conversions: 327, synced_at: new Date() });
    const rec = (await gen(ws, basics)).audience.adSets[0].recommendation;
    assert.equal(rec.kind, 'broad');
    assert.ok(rec.evidence.some((e) => /327 conversions/.test(e)), rec.evidence.join(' | '));
    assert.ok(rec.evidence.some((e) => /3\.2x return/.test(e)));
    assert.equal(rec.confidence.level, 'high');
    assert.equal(rec.reason, 'Wide reach suits a first test.');
  });

  test('with no history it says so, and confidence is low', async () => {
    const ws = await h.makeWorkspace();
    const basics = await h.makeMetaBasics(ws.org, ws.owner.id);
    const rec = (await gen(ws, basics)).audience.adSets[0].recommendation;
    assert.ok(rec.evidence.some((e) => /untested here/.test(e)));
    assert.equal(rec.confidence.level, 'low');
    assert.notEqual(rec.risk.level, 'low');
  });

  test('history from another workspace is never used', async () => {
    const other = await h.makeWorkspace();
    const ob = await h.makeMetaBasics(other.org, other.owner.id);
    const camp = await h.row('meta_campaigns', { organization_id: other.org, ad_account_id: ob.acct });
    const adSet = await h.row('meta_ad_sets', { organization_id: other.org, campaign_id: camp, targeting: JSON.stringify({ geo_locations: { countries: ['IN'] } }) });
    const ad = await h.row('meta_ads', { organization_id: other.org, ad_set_id: adSet });
    await h.row('meta_ad_insights', { ad_id: ad, spend: 10000, revenue: 90000, conversions: 999, synced_at: new Date() });
    const ws = await h.makeWorkspace();
    const basics = await h.makeMetaBasics(ws.org, ws.owner.id);
    const rec = (await gen(ws, basics)).audience.adSets[0].recommendation;
    assert.ok(!rec.evidence.some((e) => /999/.test(e)));
  });
});

// ---------------------------------------------------------------------------------------------------------------------------------------------------------------
// Don't optimize too frequently: the observation window and the minimum evidence thresholds.
describe('the optimizer does not keep changing a campaign', () => {
  const answer = (action, reason = 'Because.') => JSON.stringify({ recommendationText: `Do ${action}.`, recommendedAction: action, reason });
  let aiCalls;
  const ask = (action) => { aiCalls = 0; ai.generateText = async () => { aiCalls += 1; return answer(action); }; };
  const anomalies = (ctx) => h.models.CampaignAnomaly.findAll({ where: { organizationId: ctx.ws.org }, order: [['id', 'ASC']] });
  // established campaign with a clear, statistically real fall in click-through rate
  const established = async (over = {}) => {
    const ctx = await campaignWith({ days: 20, before: { clicks: 300, ctr: 3, conversions: 30 }, now: { clicks: 200, ctr: 2, conversions: 30 }, ...over });
    await h.sequelize.query('UPDATE meta_campaigns SET start_time = ? WHERE id = ?', { replacements: [new Date(Date.now() - 60 * DAY), ctx.campaign] });
    return ctx;
  };

  test('a campaign still in its learning period is observed: a signal is held, the AI is never asked, and nothing is recommended', async () => {
    const ctx = await campaignWith({ days: 4, before: { clicks: 300, ctr: 3 }, now: { clicks: 200, ctr: 2 } });
    await run(ctx);
    const a = (await anomalies(ctx))[0];
    assert.ok(a, 'the signal is still detected - observing is not blindness');
    ask('refresh_creative');
    await recs.generateRecommendation(ctx.ws.org, ctx.ws.owner.id, a.id);
    assert.equal(aiCalls, 0, 'no AI spend while observing');
    const fresh = await h.models.CampaignAnomaly.findByPk(a.id);
    assert.equal(fresh.recommendationText, null);
    assert.equal(fresh.recommendationDetail.held.stage, 'before_ai');
    const r = await reviewOf(ctx);
    assert.equal(r.outcome, 'observing');
    assert.match(r.reason, /being held until the window ends|held/i);
  });

  test('Day 1 bad result -> change -> Day 2 still bad: the second change is NOT made, and a fresh recommendation waits for the window', async () => {
    const ctx = await established();
    await run(ctx);
    const list = await anomalies(ctx);
    assert.ok(list.length >= 1);
    await h.row('optimization_settings', { organization_id: ctx.ws.org, action_type: 'refresh_creative', approval_level: 'ai_executes' });
    ask('refresh_creative');
    await recs.generateRecommendation(ctx.ws.org, ctx.ws.owner.id, list[0].id);
    const first = await execution.processRecommendationForAutomation(await h.models.CampaignAnomaly.findByPk(list[0].id));
    assert.equal(first.executedAutonomously, true, 'the first change is allowed');

    // a second signal on the same campaign, recommended in the same breath: the cooldown from the first change blocks it
    const second = await h.models.CampaignAnomaly.create({ organizationId: ctx.ws.org, platform: 'meta', campaignId: ctx.campaign, type: 'creative_fatigue', severity: 'medium', explanation: 'Frequency rising.', supportingData: {}, status: 'active', detectedAt: new Date(), recommendationText: 'Refresh again.', recommendedAction: 'refresh_creative', recommendationGeneratedAt: new Date() });
    assert.equal(await execution.processRecommendationForAutomation(second), null);
    assert.equal(await h.models.OptimizationAction.count({ where: { organizationId: ctx.ws.org, status: 'executed' } }), 1, 'only one change was made');
    const held = await h.models.CampaignAnomaly.findByPk(second.id);
    assert.equal(held.recommendationText, null, 'the stale recommendation is dropped, never executed late');
    assert.equal(held.recommendationDetail.held.stage, 'before_execute');
    assert.match(held.recommendationDetail.held.gate.summary, /undisturbed days/);

    // and asking again does not call the AI while the window is open
    ask('refresh_creative');
    await recs.generateRecommendation(ctx.ws.org, ctx.ws.owner.id, second.id);
    assert.equal(aiCalls, 0);
    assert.equal((await h.models.CampaignAnomaly.findByPk(second.id)).recommendationDetail.held.stage, 'before_ai');
  });

  test('once the cooldown has passed the campaign is judged again, from fresh data', async () => {
    const ctx = await established();
    await run(ctx);
    const list = await anomalies(ctx);
    await h.row('optimization_settings', { organization_id: ctx.ws.org, action_type: 'refresh_creative', approval_level: 'ai_executes' });
    ask('refresh_creative');
    await recs.generateRecommendation(ctx.ws.org, ctx.ws.owner.id, list[0].id);
    await execution.processRecommendationForAutomation(await h.models.CampaignAnomaly.findByPk(list[0].id));
    await h.sequelize.query('UPDATE optimization_actions SET executed_at = ? WHERE organization_id = ?', { replacements: [new Date(Date.now() - 6 * DAY), ctx.ws.org] });
    // 6 days after the change a creative refresh (cooldown 5) is allowed in principle, but only 6 days of data are undisturbed: still short of the 7 it needs
    const d = list[0];
    await h.models.CampaignAnomaly.update({ recommendationText: null, recommendedAction: null, recommendationDetail: null }, { where: { id: d.id } });
    ask('refresh_creative');
    await recs.generateRecommendation(ctx.ws.org, ctx.ws.owner.id, d.id);
    const stillShort = await h.models.CampaignAnomaly.findByPk(d.id);
    assert.ok(stillShort.recommendationDetail.held || stillShort.recommendationText === null || stillShort.recommendedAction === 'no_action_needed');
    await h.sequelize.query('UPDATE optimization_actions SET executed_at = ? WHERE organization_id = ?', { replacements: [new Date(Date.now() - 9 * DAY), ctx.ws.org] });
    await h.models.CampaignAnomaly.update({ recommendationText: null, recommendedAction: null, recommendationDetail: null }, { where: { id: d.id } });
    ask('refresh_creative');
    await recs.generateRecommendation(ctx.ws.org, ctx.ws.owner.id, d.id);
    assert.equal(aiCalls, 1, 'asked now');
    assert.equal((await h.models.CampaignAnomaly.findByPk(d.id)).recommendedAction, 'refresh_creative');
  });

  test('a budget increase needs 30 conversions: with 12 it becomes a recorded hold, and is made automatically once the evidence exists', async () => {
    const ctx = await established({ before: { clicks: 300, ctr: 3, conversions: 1 }, now: { clicks: 200, ctr: 2, conversions: 0 } });
    await run(ctx);
    const a = (await anomalies(ctx)).find((x) => x.type === 'ctr_drop');
    await h.models.CampaignAnomaly.update({ status: 'dismissed' }, { where: { organizationId: ctx.ws.org, id: { [require('sequelize').Op.ne]: a.id } } }); // this test is about the one signal
    ask('increase_budget');
    await recs.generateRecommendation(ctx.ws.org, ctx.ws.owner.id, a.id);
    const held = await h.models.CampaignAnomaly.findByPk(a.id);
    assert.equal(held.recommendedAction, 'no_action_needed');
    assert.match(held.recommendationText, /Holding off on "increase budget"/);
    assert.match(held.recommendationText, /conversions \d+ of 30/);
    assert.equal(held.recommendationDetail.held.stage, 'after_ai');
    assert.equal(held.recommendationDetail.held.aiRecommendation.action, 'increase_budget');
    assert.equal(await execution.processRecommendationForAutomation(held), null, 'a hold is not an action');
    assert.equal((await reviewOf(ctx)).outcome, 'observing');
    assert.match((await reviewOf(ctx)).headline, /Holding off/);

    // evidence arrives: the hold is reconsidered and a fresh recommendation is made
    await h.sequelize.query('UPDATE meta_campaign_insights SET conversions = 4 WHERE campaign_id = ?', { replacements: [ctx.campaign] });
    await h.mirrorDaily(ctx.campaign);
    ask('increase_budget');
    await recs.generateMissingRecommendations(ctx.ws.org, ctx.ws.owner.id);
    const later = await h.models.CampaignAnomaly.findByPk(a.id);
    assert.equal(later.recommendedAction, 'increase_budget', later.recommendationText);
    assert.equal(later.recommendationDetail.held, undefined);
  });

  test('a movement that could be chance is not acted on, even in an established campaign', async () => {
    const ctx = await established({ before: { clicks: 200, ctr: 2.4 }, now: { clicks: 196, ctr: 1.9 } });
    await run(ctx);
    const a = (await anomalies(ctx)).find((x) => x.type === 'ctr_drop');
    assert.ok(a, 'the drop is detected (CTR column fell 20%+)');
    ask('refresh_creative');
    await recs.generateRecommendation(ctx.ws.org, ctx.ws.owner.id, a.id);
    const out = await h.models.CampaignAnomaly.findByPk(a.id);
    assert.equal(out.recommendedAction, 'no_action_needed');
    assert.match(out.recommendationText, /Could easily be chance/);
  });

  test('the same big movement in an established campaign IS acted on - and the evidence cites the statistical test', async () => {
    const ctx = await established();
    await run(ctx);
    const a = (await anomalies(ctx)).find((x) => x.type === 'ctr_drop');
    ask('refresh_creative');
    await recs.generateRecommendation(ctx.ws.org, ctx.ws.owner.id, a.id);
    const out = await h.models.CampaignAnomaly.findByPk(a.id);
    assert.equal(out.recommendedAction, 'refresh_creative', out.recommendationText);
    assert.ok(out.recommendationDetail.evidence.some((e) => /Statistically significant/.test(e)));
    assert.ok(out.recommendationDetail.confidence.factors.some((f) => f.key === 'significance' && f.points > 0));
  });

  test('the thresholds are published to members, as enforced', async () => {
    const ctx = await established();
    const r = await srv.call('GET', `/organizations/${ctx.ws.org}/optimization/thresholds`, { token: ctx.ws.owner.token });
    assert.equal(r.status, 200, r.text);
    const inc = r.json.data.actions.find((a) => a.key === 'increase_budget');
    assert.equal(inc.minConversions, 30);
    assert.equal(r.json.data.learningPeriodDays, 7);
    const other = await h.makeWorkspace();
    assert.ok([403, 404].includes((await srv.call('GET', `/organizations/${ctx.ws.org}/optimization/thresholds`, { token: other.owner.token })).status));
  });
});
