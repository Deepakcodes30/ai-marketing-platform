// The Google Manage page shows the same overview as the Meta one: totals for the last sync and a daily spend chart. Both come from data already synced; nothing calls Google.
const h = require('../helpers/db');
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { start } = require('../helpers/http');
const { encrypt } = require('../../src/utils/tokenEncryption.util');

let api;
before(async () => { api = await start(); });
after(async () => { await api.close(); await h.sequelize.close(); });
const DAY = 86400000;
const dayStr = (n) => new Date(Date.now() - n * DAY).toISOString().slice(0, 10);

const world = async () => {
  const ws = await h.makeWorkspace();
  const acct = await h.row('google_ad_accounts', { organization_id: ws.org, connected_by_user_id: ws.owner.id, status: 'connected', google_customer_id: '1234567890', refresh_token: encrypt('r') });
  const mk = (name) => h.row('google_campaigns', { organization_id: ws.org, ad_account_id: acct, google_campaign_id: `GC${h.unique()}`, status: 'ENABLED', name });
  return { ws, acct, a: await mk('Search A'), b: await mk('Search B') };
};
const get = (w, path, token = w.ws.owner.token) => api.call('GET', `/organizations/${w.ws.org}/google-ads/${path}`, { token });

describe('Google Manage overview', () => {
  test('dashboard totals are the same shape as Meta\'s, worked out from the latest sync of each campaign', async () => {
    const w = await world();
    await h.row('google_ad_insights', { campaign_id: w.a, spend: 100, impressions: 1000, clicks: 50, conversions: 5, conversions_value: 400, synced_at: new Date() });
    await h.row('google_ad_insights', { campaign_id: w.b, spend: 50, impressions: 500, clicks: 10, conversions: 0, conversions_value: 0, synced_at: new Date() });
    const r = await get(w, 'dashboard'); assert.equal(r.status, 200, r.text);
    const s = r.json.data.summary; assert.equal(s.campaignCount, 2); assert.equal(s.campaignsWithData, 2);
    assert.equal(s.spend, 150); assert.equal(s.clicks, 60); assert.equal(s.conversions, 5); assert.equal(s.roas, 400 / 150); assert.equal(s.ctr, (60 / 1500) * 100); assert.equal(s.cpa, 30);
  });
  test('the spend chart uses the daily history, one point per day across campaigns, oldest first, and ignores days outside the window', async () => {
    const w = await world();
    for (const [c, d, spend] of [[w.a, 3, 10], [w.b, 3, 5], [w.a, 1, 20], [w.a, 40, 99]]) await h.row('google_campaign_daily_insights', { campaign_id: c, date: dayStr(d), spend, impressions: 1, clicks: 1, conversions: 0, revenue: 0 });
    const r = await get(w, 'spend-trend?days=30'); assert.equal(r.status, 200, r.text);
    assert.deepEqual(r.json.data.trend, [{ date: dayStr(3), spend: 15 }, { date: dayStr(1), spend: 20 }]);
  });
  test('with no daily history yet, the once-a-day snapshots are used; with no campaigns the chart is empty', async () => {
    const w = await world(); await h.row('google_ad_insights', { campaign_id: w.a, spend: 7, impressions: 1, clicks: 1, conversions: 0, conversions_value: 0, synced_at: new Date() });
    assert.deepEqual((await get(w, 'spend-trend')).json.data.trend.map((p) => p.spend), [7]);
    const empty = await h.makeWorkspace(); assert.deepEqual((await api.call('GET', `/organizations/${empty.org}/google-ads/spend-trend`, { token: empty.owner.token })).json.data.trend, []);
  });
  test('only members of the workspace can read it', async () => {
    const w = await world(); const other = await h.makeWorkspace();
    assert.equal((await get(w, 'dashboard', other.owner.token)).status, 404); assert.equal((await get(w, 'spend-trend', other.owner.token)).status, 404);
    assert.equal((await get(w, 'dashboard', (await w.ws.withRole('viewer')).token)).status, 200);
  });
});
