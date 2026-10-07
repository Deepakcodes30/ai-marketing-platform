const h = require('../helpers/db');
const fakeGoogle = require('../helpers/fakeGoogle');
const { test, describe, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const gates = require('../../src/services/optimizationGate.service');
const detection = require('../../src/services/anomalyDetection.service');
const daily = require('../../src/services/dailySeries.service');
const gsync = require('../../src/services/googleDailySync.service');
const { encrypt } = require('../../src/utils/tokenEncryption.util');

after(() => h.sequelize.close());
let g;
afterEach(() => { if (g) g.restore(); g = null; });
const DAY = 86400000;
const dayStr = (n) => new Date(Date.now() - n * DAY).toISOString().slice(0, 10);

const metaCampaign = async () => {
  const ws = await h.makeWorkspace();
  const acct = await h.row('meta_ad_accounts', { organization_id: ws.org, status: 'connected', access_token: encrypt('t') });
  const campaign = await h.row('meta_campaigns', { organization_id: ws.org, ad_account_id: acct, status: 'ACTIVE', start_time: new Date(Date.now() - 40 * DAY) });
  return { ws, acct, campaign };
};
const gateFor = async (campaignId, action = 'increase_budget') => {
  const campaign = await h.models.MetaCampaign.findByPk(campaignId);
  const { evaluation } = await detection.evaluateCampaign(campaign, 'meta');
  return gates.gateForCampaign({ campaign, platform: 'meta', action, anomalyType: 'ctr_drop', evaluation });
};

describe('evidence is counted on real days, not on overlapping 30-day snapshots', () => {
  test('twenty "last 30 days" snapshots do not make a campaign look like it has twenty days of 30-day data', async () => {
    const c = await metaCampaign();
    // every sync stores a snapshot of the trailing 30 days: each one already contains ~300 conversions
    for (let d = 20; d >= 1; d -= 1) await h.row('meta_campaign_insights', { campaign_id: c.campaign, spend: 9000, impressions: 400000, clicks: 9000, ctr: 2, cpm: 20, frequency: 1.5, conversions: 300, revenue: 30000, synced_at: new Date(Date.now() - d * DAY) });
    // the real days: a small campaign - 8 days, 1 conversion a day
    for (let d = 8; d >= 1; d -= 1) await h.row('meta_campaign_daily_insights', { campaign_id: c.campaign, date: dayStr(d), spend: 5, impressions: 600, clicks: 12, purchases: 1, leads: 0, revenue: 20 });
    const gate = await gateFor(c.campaign);
    const conv = gate.checks.find((x) => x.key === 'conversions');
    assert.equal(conv.have, 8, 'real conversions, not 6,000 from adding snapshots up');
    assert.equal(gate.allowed, false);
    assert.equal(gate.state, 'insufficient');
    assert.equal(gate.checks.find((x) => x.key === 'days').have, 8);
  });
  test('with no daily data yet there is no evidence yet - the optimizer holds still rather than trusting snapshots', async () => {
    const c = await metaCampaign();
    for (let d = 20; d >= 1; d -= 1) await h.row('meta_campaign_insights', { campaign_id: c.campaign, spend: 9000, impressions: 400000, clicks: 9000, ctr: 2, cpm: 20, frequency: 1.5, conversions: 300, revenue: 30000, synced_at: new Date(Date.now() - d * DAY) });
    const gate = await gateFor(c.campaign);
    assert.equal(gate.allowed, false); assert.equal(gate.checks.find((x) => x.key === 'days').have, 0);
  });
  test('enough real days and events let the same campaign pass', async () => {
    const c = await metaCampaign();
    for (let d = 20; d >= 1; d -= 1) await h.row('meta_campaign_daily_insights', { campaign_id: c.campaign, date: dayStr(d), spend: 400, impressions: 20000, clicks: 400, purchases: 20, leads: 0, revenue: 1600 });
    assert.equal((await gateFor(c.campaign)).allowed, true);
  });
  test('evidence is counted from the day AFTER the last change (the change day is half before, half after)', async () => {
    const c = await metaCampaign();
    for (let d = 20; d >= 1; d -= 1) await h.row('meta_campaign_daily_insights', { campaign_id: c.campaign, date: dayStr(d), spend: 400, impressions: 20000, clicks: 400, purchases: 20, leads: 0, revenue: 1600 });
    const series = await daily.loadDailySeries('meta', { id: c.campaign });
    const changeAt = new Date(`${dayStr(8)}T14:00:00Z`);
    const stable = gates.measureStable(series, changeAt);
    assert.equal(stable.days, 7, 'days 7..1 ago - the change day itself is excluded');
  });
});

describe('the daily series', () => {
  test('today (a day in progress) is never included, and only the requested window is returned', async () => {
    const c = await metaCampaign();
    for (const d of [0, 1, 2, 40]) await h.row('meta_campaign_daily_insights', { campaign_id: c.campaign, date: dayStr(d), spend: 1, impressions: 1, clicks: 1, purchases: 1, leads: 0, revenue: 0 });
    const s = await daily.loadDailySeries('meta', { id: c.campaign }, { days: 30 });
    assert.deepEqual(s.map((r) => r.date), [dayStr(2), dayStr(1)]);
  });
  test('a lead-generation campaign counts leads as its conversions; a sales campaign counts purchases', async () => {
    const leads = await metaCampaign(); const sales = await metaCampaign();
    await h.row('meta_campaign_daily_insights', { campaign_id: leads.campaign, date: dayStr(1), spend: 10, impressions: 100, clicks: 10, purchases: 0, leads: 7, revenue: 0 });
    await h.row('meta_campaign_daily_insights', { campaign_id: sales.campaign, date: dayStr(1), spend: 10, impressions: 100, clicks: 10, purchases: 3, leads: 1, revenue: 90 });
    assert.equal((await daily.loadDailySeries('meta', { id: leads.campaign }))[0].conversions, 7);
    assert.equal((await daily.loadDailySeries('meta', { id: sales.campaign }))[0].conversions, 3);
  });
});

describe('Google daily results', () => {
  const googleSetup = async () => {
    const ws = await h.makeWorkspace();
    const acct = await h.row('google_ad_accounts', { organization_id: ws.org, connected_by_user_id: ws.owner.id, status: 'connected', google_customer_id: '1234567890', refresh_token: encrypt('r') });
    const gc = `GC${h.unique()}`;
    const campaign = await h.row('google_campaigns', { organization_id: ws.org, ad_account_id: acct, google_campaign_id: gc, status: 'ENABLED' });
    g = fakeGoogle.create();
    const post = async (body) => (await require('axios').post('https://googleads.googleapis.com/x/googleAds:search', body)).data;
    return { ws, acct: await h.models.GoogleAdAccount.unscoped().findByPk(acct), campaign, gc, post };
  };
  test('the first sync backfills 90 days; the results land as one row per campaign per day, in units not micros', async () => {
    const c = await googleSetup();
    g.daily([{ googleCampaignId: c.gc, date: dayStr(3), spend: 12.5, impressions: 900, clicks: 40, conversions: 2.5, revenue: 250 }, { googleCampaignId: c.gc, date: dayStr(2), spend: 10, impressions: 800, clicks: 30, conversions: 1, revenue: 90 }, { googleCampaignId: 'OTHER', date: dayStr(2), spend: 99, impressions: 1, clicks: 1, conversions: 1, revenue: 1 }]);
    const r = await gsync.syncGoogleDailyInsights({ post: c.post, account: c.acct });
    assert.equal(r.saved, 2);
    assert.match(g.state.queries[0], new RegExp(`BETWEEN '${dayStr(90)}'`));
    const rows = await h.models.GoogleCampaignDailyInsight.findAll({ where: { campaignId: c.campaign }, order: [['date', 'ASC']] });
    assert.deepEqual(rows.map((x) => [Number(x.spend), Number(x.clicks), Number(x.conversions), Number(x.revenue)]), [[12.5, 40, 2.5, 250], [10, 30, 1, 90]]);
  });
  test('a repeat inside the throttle window does nothing; later it re-reads only the last 7 days and corrects revised numbers', async () => {
    const c = await googleSetup();
    g.daily([{ googleCampaignId: c.gc, date: dayStr(3), spend: 10, impressions: 100, clicks: 10, conversions: 1, revenue: 10 }]);
    await gsync.syncGoogleDailyInsights({ post: c.post, account: c.acct });
    assert.deepEqual(await gsync.syncGoogleDailyInsights({ post: c.post, account: c.acct }), { skipped: 'synced recently' });
    g.daily([{ googleCampaignId: c.gc, date: dayStr(3), spend: 10, impressions: 100, clicks: 10, conversions: 4, revenue: 40 }]);
    const later = await gsync.syncGoogleDailyInsights({ post: c.post, account: c.acct, now: new Date(Date.now() + 25 * 3600000) });
    assert.equal(later.saved, 1);
    assert.match(g.state.queries.at(-1), new RegExp(`BETWEEN '${dayStr(3 + 7)}'`));
    const rows = await h.models.GoogleCampaignDailyInsight.findAll({ where: { campaignId: c.campaign } });
    assert.equal(rows.length, 1); assert.equal(Number(rows[0].conversions), 4);
  });
  test('a Google failure never throws - the structural sync must not break - and saves nothing', async () => {
    const c = await googleSetup(); g.state.failDaily = true;
    const r = await gsync.syncGoogleDailyInsights({ post: c.post, account: c.acct });
    assert.ok(r.error);
    assert.equal(await h.models.GoogleCampaignDailyInsight.count({ where: { campaignId: c.campaign } }), 0);
  });
  test('Google campaigns are evaluated on their real days too', async () => {
    const c = await googleSetup();
    for (let d = 10; d >= 1; d -= 1) await h.row('google_campaign_daily_insights', { campaign_id: c.campaign, date: dayStr(d), spend: 50, impressions: 2000, clicks: 100, conversions: 5, revenue: 400 });
    const campaign = await h.models.GoogleCampaign.findByPk(c.campaign);
    const { evaluation } = await detection.evaluateCampaign(campaign, 'google');
    assert.equal(evaluation.daily.length, 10); assert.equal(evaluation.daily[0].conversions, 5);
    const gate = await gates.gateForCampaign({ campaign, platform: 'google', action: 'decrease_budget', anomalyType: 'ctr_drop', evaluation });
    assert.equal(gate.checks.find((x) => x.key === 'clicks').have, 1000);
  });
});
