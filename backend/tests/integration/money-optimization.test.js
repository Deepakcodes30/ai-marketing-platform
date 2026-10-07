const h = require('../helpers/db');
const fake = require('../helpers/fakeMeta');
const { test, describe, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const exec = require('../../src/services/optimizationExecution.service');
const settings = require('../../src/services/optimization.service');
const { encrypt } = require('../../src/utils/tokenEncryption.util');

let meta;
afterEach(() => { if (meta) meta.restore(); meta = null; });
after(() => h.sequelize.close());

// A workspace with a live Meta campaign (`adSets` ad sets, each with one ad), an active anomaly recommending `recommended`, and the approval level for that action.
const setup = async ({ recommended = 'increase_budget', level = 'ai_executes', budget = 20, adSets = 1 } = {}) => {
  const ws = await h.makeWorkspace();
  const acct = await h.row('meta_ad_accounts', { organization_id: ws.org, connected_by_user_id: ws.owner.id, status: 'connected', access_token: encrypt('tok') });
  const campaign = await h.row('meta_campaigns', { organization_id: ws.org, ad_account_id: acct, status: 'ACTIVE' });
  // an established campaign: 20 days of stable data, so the observation window and minimum-evidence gate is satisfied
  for (let d = 20; d >= 1; d -= 1) {
    await h.row('meta_campaign_insights', { campaign_id: campaign, spend: 400, impressions: 20000, clicks: d > 10 ? 400 : 240, ctr: d > 10 ? 2 : 1.2, cpm: 20, frequency: 1.5, conversions: 20, revenue: 1600, synced_at: new Date(Date.now() - d * 86400000) });
  }
  await h.mirrorDaily(campaign);
  const sets = []; const ads = [];
  for (let i = 0; i < adSets; i++) {
    const s = await h.row('meta_ad_sets', { organization_id: ws.org, campaign_id: campaign, daily_budget: budget, meta_ad_set_id: `AS${h.unique()}` });
    sets.push(s);
    ads.push(await h.row('meta_ads', { organization_id: ws.org, ad_set_id: s, meta_ad_id: `AD${h.unique()}`, status: 'ACTIVE' }));
  }
  const anomalyFor = (rec = recommended, target = ads[0]) => h.row('campaign_anomalies', {
    organization_id: ws.org, platform: 'meta', type: 'ctr_drop', campaign_id: campaign, severity: 'high', explanation: 'x', status: 'active', detected_at: new Date(),
    recommendation_text: 'do the thing', recommended_action: rec, target_ad_id: target,
  });
  const anomaly = await anomalyFor();
  if (level) await settings.updateSetting(ws.org, ws.owner.id, recommended === 'replace_creative' ? 'launch_replacement' : recommended, level).catch(() => {});
  meta = fake.create();
  return { ws, acct, campaign, sets, ads, anomaly, anomalyFor };
};
const budgetOf = async (adSetId) => Number((await h.models.MetaAdSet.findByPk(adSetId)).dailyBudget);
const actions = (org) => h.models.OptimizationAction.findAll({ where: { organizationId: org }, order: [['id', 'ASC']] });
const budgetPosts = () => meta.state.posts.filter((p) => p.params && p.params.daily_budget !== undefined);
const run = () => exec.processAllForAutomation();
// the scheduler processes every active anomaly in the system; keep each test's own scope by looking only at its organisation

describe('automation levels', () => {
  test('manual: an action is proposed and nothing is changed on Meta', async () => {
    const c = await setup({ level: 'manual' });
    await run();
    const [a] = await actions(c.ws.org);
    assert.equal(a.status, 'proposed'); assert.equal(a.executedAutonomously, false);
    assert.equal(budgetPosts().length, 0);
    assert.equal(await budgetOf(c.sets[0]), 20);
  });
  test('"AI recommends": still proposed, still nothing changed', async () => {
    const c = await setup({ level: 'ai_recommends' });
    await run();
    assert.equal((await actions(c.ws.org))[0].status, 'proposed');
    assert.equal(budgetPosts().length, 0);
  });
  test('no setting at all defaults to manual', async () => {
    const c = await setup({ level: null });
    await run();
    assert.equal((await actions(c.ws.org))[0].status, 'proposed');
    assert.equal(meta.state.posts.length, 0);
  });
  test('"AI executes" changes the budget on Meta and in the database, and records what it did', async () => {
    const c = await setup();
    await run();
    const [a] = await actions(c.ws.org);
    assert.equal(a.status, 'executed'); assert.equal(a.executedAutonomously, true);
    assert.equal(budgetPosts().length, 1);
    assert.equal(a.previousValue.dailyBudget, 20); assert.equal(a.newValue.dailyBudget, 23);
    assert.equal(await budgetOf(c.sets[0]), 23);
  });
  test('only the owner can change automation levels', async () => {
    const c = await setup({ level: null });
    for (const role of ['admin', 'editor', 'viewer']) {
      const u = await c.ws.withRole(role);
      await assert.rejects(() => settings.updateSetting(c.ws.org, u.id, 'pause_ad', 'ai_executes'), (e) => e.statusCode === 403, role);
    }
    const stranger = await h.makeUser();
    await assert.rejects(() => settings.updateSetting(c.ws.org, stranger.id, 'pause_ad', 'ai_executes'), (e) => e.statusCode === 404);
  });
  test('invalid levels and action types are refused', async () => {
    const c = await setup({ level: null });
    await assert.rejects(() => settings.updateSetting(c.ws.org, c.ws.owner.id, 'pause_ad', 'ai_does_whatever'), /Invalid approval level/);
    await assert.rejects(() => settings.updateSetting(c.ws.org, c.ws.owner.id, 'delete_account', 'ai_executes'), /Invalid action type/);
  });
});

describe('launching replacement ads can never be automatic', () => {
  test('the setting itself is refused', async () => {
    const c = await setup({ level: null });
    await assert.rejects(() => settings.updateSetting(c.ws.org, c.ws.owner.id, 'launch_replacement', 'ai_executes'), /can never be set to fully automatic/);
  });
  test('even if the database says ai_executes, the scheduler only proposes it', async () => {
    const c = await setup({ recommended: 'replace_creative', level: null });
    await h.row('optimization_settings', { organization_id: c.ws.org, action_type: 'launch_replacement', approval_level: 'ai_executes' });
    await run();
    const [a] = await actions(c.ws.org);
    assert.equal(a.actionType, 'launch_replacement');
    assert.equal(a.status, 'proposed'); assert.equal(a.executedAutonomously, false);
    assert.equal(meta.state.posts.length, 0);
  });
});

describe('budget changes', () => {
  test('an increase is 15% and a decrease is 15%, never more than the 30% hard cap', async () => {
    const up = await setup({ recommended: 'increase_budget', budget: 100 });
    await run();
    assert.equal(await budgetOf(up.sets[0]), 115);
    const down = await setup({ recommended: 'decrease_budget', budget: 100 });
    await run();
    assert.equal(await budgetOf(down.sets[0]), 85);
    for (const c of [up, down]) {
      const [a] = await actions(c.ws.org);
      const ratio = Math.abs(a.newValue.dailyBudget - a.previousValue.dailyBudget) / a.previousValue.dailyBudget;
      assert.ok(ratio <= 0.3 + 1e-9, `change ratio ${ratio}`);
    }
  });
  test('the amount sent to Meta is in the smallest currency unit and matches the database', async () => {
    const c = await setup({ budget: 33.33 });
    await run();
    assert.equal(budgetPosts()[0].params.daily_budget, Math.round((await budgetOf(c.sets[0])) * 100));
    assert.equal(await budgetOf(c.sets[0]), 38.33); // 33.33 * 1.15 = 38.3295
  });
  test('a budget that is zero or missing is never "adjusted"', async () => {
    const c = await setup({ budget: 0 });
    await run();
    const [a] = await actions(c.ws.org);
    assert.equal(a.status, 'failed'); assert.match(a.errorMessage, /No current budget/);
    assert.equal(budgetPosts().length, 0);
  });
  test('if Meta refuses, the budget in the database is not changed and the action is marked failed', async () => {
    const c = await setup();
    meta.failAt(1, 'rejected');
    await run();
    const [a] = await actions(c.ws.org);
    assert.equal(a.status, 'failed');
    assert.equal(await budgetOf(c.sets[0]), 20, 'no phantom change');
  });
  test('pausing an ad sends PAUSED for that exact ad and nothing else', async () => {
    const c = await setup({ recommended: 'pause_ad' });
    await run();
    const [a] = await actions(c.ws.org);
    assert.equal(a.status, 'executed');
    assert.equal(meta.state.posts.length, 1);
    assert.equal(meta.state.posts[0].params.status, 'PAUSED');
    assert.match(meta.state.posts[0].url, new RegExp((await h.models.MetaAd.findByPk(c.ads[0])).metaAdId));
  });
});

describe('the same change is never applied twice', () => {
  test('running the scheduler again does nothing new', async () => {
    const c = await setup();
    await run(); await run(); await run();
    assert.equal((await actions(c.ws.org)).length, 1);
    assert.equal(budgetPosts().length, 1);
    assert.equal(await budgetOf(c.sets[0]), 23);
  });
  test('five schedulers firing at the same instant change the budget once', async () => {
    const c = await setup();
    meta.restore(); meta = fake.create({ latencyMs: 15 });
    await Promise.all(Array.from({ length: 5 }, run));
    assert.equal((await actions(c.ws.org)).length, 1);
    assert.equal(budgetPosts().length, 1);
    assert.equal(await budgetOf(c.sets[0]), 23);
  });
  test('a second autonomous change to the same ad set on the same day is refused (daily cap)', async () => {
    const c = await setup();
    await run();
    const second = await c.anomalyFor('increase_budget');
    await run();
    const all = await actions(c.ws.org);
    // the second change never goes out: the cooldown after a change (or, failing that, the daily cap) stops it
    assert.equal(all.filter((a) => a.status === 'executed').length, 1);
    assert.ok(!all.some((a) => a.anomalyId === second && a.status === 'executed'));
    assert.equal(budgetPosts().length, 1);
    assert.equal(await budgetOf(c.sets[0]), 23);
  });
  test('the daily cap also applies to pausing the same ad', async () => {
    const c = await setup({ recommended: 'pause_ad' });
    await run();
    await c.anomalyFor('pause_ad');
    await run();
    assert.equal(meta.state.posts.filter((p) => p.params.status === 'PAUSED').length, 1);
  });
  test('moving budget between ad sets is capped too: two anomalies on one day move money once', async () => {
    const c = await setup({ recommended: 'shift_budget', adSets: 2, budget: 100 });
    await run();
    await c.anomalyFor('shift_budget');
    await run();
    const shifts = (await actions(c.ws.org)).filter((a) => a.actionType === 'shift_budget' && a.status === 'executed');
    assert.equal(shifts.length, 1, 'only one autonomous budget shift per campaign per day');
    assert.equal(budgetPosts().length, 2, 'one shift = two ad set updates');
  });
});

describe('manual approval of a proposed action', () => {
  const proposed = async (opts) => { const c = await setup({ level: 'manual', ...opts }); await run(); const [a] = await actions(c.ws.org); return { c, a }; };

  test('an editor can approve; it executes once', async () => {
    const { c, a } = await proposed();
    const editor = await c.ws.withRole('editor');
    await exec.approveAndExecute(c.ws.org, editor.id, a.id);
    assert.equal(budgetPosts().length, 1);
    assert.equal(await budgetOf(c.sets[0]), 23);
    assert.equal((await h.models.OptimizationAction.findByPk(a.id)).executedAutonomously, false);
  });
  test('a viewer cannot', async () => {
    const { c, a } = await proposed();
    const viewer = await c.ws.withRole('viewer');
    await assert.rejects(() => exec.approveAndExecute(c.ws.org, viewer.id, a.id), (e) => e.statusCode === 403);
    assert.equal(meta.state.posts.length, 0);
  });
  test('another organisation cannot approve it, even knowing the id', async () => {
    const { c, a } = await proposed();
    const other = await h.makeWorkspace();
    await assert.rejects(() => exec.approveAndExecute(other.org, other.owner.id, a.id), (e) => [403, 404].includes(e.statusCode));
    assert.equal(meta.state.posts.length, 0);
  });
  test('a double click executes once', async () => {
    const { c, a } = await proposed();
    meta.restore(); meta = fake.create({ latencyMs: 15 });
    await Promise.allSettled([exec.approveAndExecute(c.ws.org, c.ws.owner.id, a.id), exec.approveAndExecute(c.ws.org, c.ws.owner.id, a.id), exec.approveAndExecute(c.ws.org, c.ws.owner.id, a.id)]);
    assert.equal(budgetPosts().length, 1);
    assert.equal(await budgetOf(c.sets[0]), 23);
  });
  test('approving again later does not apply it again', async () => {
    const { c, a } = await proposed();
    await exec.approveAndExecute(c.ws.org, c.ws.owner.id, a.id);
    await exec.approveAndExecute(c.ws.org, c.ws.owner.id, a.id).catch(() => {});
    assert.equal(budgetPosts().length, 1);
    assert.equal(await budgetOf(c.sets[0]), 23);
  });
  test('a rejected action cannot then be executed', async () => {
    const { c, a } = await proposed();
    await exec.rejectAction(c.ws.org, c.ws.owner.id, a.id);
    await assert.rejects(() => exec.approveAndExecute(c.ws.org, c.ws.owner.id, a.id));
    assert.equal(meta.state.posts.length, 0);
  });
});
