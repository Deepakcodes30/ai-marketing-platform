const h = require('../helpers/db');
const axios = require('axios');
const { test, describe, after } = require('node:test');
const assert = require('node:assert/strict');

after(() => h.sequelize.close());
const day = (n) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
const q = async (s, r) => (await h.sequelize.query(s, { replacements: r }))[0];

describe('Meta daily results and judging a campaign built with a learning', () => {
  test('syncs paged daily rows once, never duplicates, then judges the campaign against earlier ones exactly once', async () => {
    const ws = await h.makeWorkspace();
    const acct = await h.row('meta_ad_accounts', { organization_id: ws.org, status: 'connected', meta_ad_account_id: 'act_1', access_token: 'x' });
    const starts = { B1: 70, B2: 65, B3: 60, B4: 55, B5: 50, T: 20 };
    const camp = {};
    for (const k of Object.keys(starts)) camp[k] = await h.row('meta_campaigns', { organization_id: ws.org, ad_account_id: acct, meta_campaign_id: `m${k}${h.unique()}`, name: k, objective: 'OUTCOME_SALES' });
    const metaId = {};
    for (const k of Object.keys(camp)) metaId[k] = (await q('SELECT meta_campaign_id m FROM meta_campaigns WHERE id = ?', [camp[k]]))[0].m;

    const all = [];
    for (const k of Object.keys(starts)) for (let i = 0; i <= starts[k]; i++) {
      const roas = k === 'T' ? 4.5 : 3;
      all.push({ campaign_id: metaId[k], date_start: day(i), spend: '100', impressions: '2000', clicks: '80',
        actions: [{ action_type: 'purchase', value: '6' }, { action_type: 'omni_purchase', value: '6' }],
        action_values: [{ action_type: 'purchase', value: String(100 * roas) }, { action_type: 'omni_purchase', value: String(100 * roas) }] });
    }
    let calls = 0;
    const realGet = axios.get;
    axios.get = async (url) => { calls += 1; return url.startsWith('NEXT') ? { data: { data: all.slice(250) } } : { data: { data: all.slice(0, 250), paging: { next: 'NEXT' } } }; };
    try {
      const sync = require('../../src/services/metaDailySync.service');
      const account = await h.models.MetaAdAccount.unscoped().findByPk(acct);
      const r1 = await sync.syncDailyInsights(account, 'tok');
      assert.equal(r1.saved, all.length);
      assert.equal(calls, 2, 'follows paging');
      assert.equal((await sync.syncDailyInsights(account, 'tok')).skipped, 'synced recently', 'throttled');
      await h.sequelize.query('UPDATE meta_campaign_daily_insights SET updated_at = NOW() - INTERVAL 2 DAY');
      await sync.syncDailyInsights(account, 'tok');
      assert.equal(Number((await q('SELECT COUNT(*) c FROM meta_campaign_daily_insights WHERE campaign_id IN (SELECT id FROM meta_campaigns WHERE organization_id = ?)', [ws.org]))[0].c), all.length, 're-sync must not duplicate');
      const p = (await q('SELECT purchases, revenue FROM meta_campaign_daily_insights WHERE campaign_id = ? LIMIT 1', [camp.T]))[0];
      assert.equal(Number(p.purchases), 6, 'purchase and omni_purchase are one purchase, not two');
      assert.equal(Number(p.revenue), 450);
    } finally { axios.get = realGet; }

    const learning = require('../../src/services/learning.service');
    const draft = await h.row('campaign_drafts', { organization_id: ws.org, ad_account_id: acct, status: 'created', meta_campaign_id: metaId.T, objective: 'OUTCOME_SALES', approved_at: new Date(), name: 'Target', created_by_user_id: ws.owner.id });
    const learn = await h.row('marketing_learnings', { organization_id: ws.org, platform: 'meta', status: 'supported', kind: 'WORKED', dedupe_key: 'a'.repeat(40), claim: 'c', applied_count: 0, better_count: 0, worse_count: 0, first_observed_at: new Date(), last_observed_at: new Date() });
    await h.row('learning_applications', { organization_id: ws.org, learning_id: learn, platform: 'meta', target_type: 'meta_campaign_draft', target_id: draft, mode: 'steer', status_at_time: 'supported' });
    const out = await learning.assessMetaCampaigns(ws.org, ws.owner.id);
    assert.equal(out.assessed[0].verdict, 'BETTER', JSON.stringify(out));
    const counts = async () => (await q('SELECT better_count b, applied_count a FROM marketing_learnings WHERE id = ?', [learn]))[0];
    assert.deepEqual([Number((await counts()).b), Number((await counts()).a)], [1, 1]);
    await learning.assessMetaCampaigns(ws.org, ws.owner.id);
    assert.equal(Number((await counts()).b), 1, 'feedback is applied once, however often the job runs');
    assert.equal((await learning.getScorecard(ws.org, ws.owner.id)).assessments[0].name, 'Target');

    const d2 = await h.row('campaign_drafts', { organization_id: ws.org, ad_account_id: acct, status: 'created', meta_campaign_id: 'mX', objective: 'OUTCOME_AWARENESS', approved_at: new Date(), name: 'Aw', created_by_user_id: ws.owner.id });
    const o2 = await learning.assessMetaCampaigns(ws.org, ws.owner.id);
    assert.equal(o2.assessed.find((a) => a.draftId === d2).verdict, 'INCONCLUSIVE', 'an awareness campaign is not judged on sales results');
  });
});
