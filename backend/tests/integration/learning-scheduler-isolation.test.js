const h = require('../helpers/db');
const { test, describe, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const models = require('../../src/models');
const googleIntel = require('../../src/services/googleIntelligence.service');
const learning = require('../../src/services/learning.service');
const sch = require('../../src/services/learning.scheduler');

after(() => h.sequelize.close());
const saved = [];
const stub = (obj, key, fn) => { saved.push([obj, key, obj[key]]); obj[key] = fn; };
afterEach(() => { while (saved.length) { const [o, k, v] = saved.pop(); o[k] = v; } });

describe('the daily job finds organisations from several places, each on its own', () => {
  test('Google account discovery failing still finds the organisations Meta, social accounts and the ledger know about', async () => {
    stub(models.GoogleAdAccount, 'unscoped', () => ({ findAll: async () => { throw new Error('google_ad_accounts unreadable'); } }));
    stub(models.MetaAdAccount, 'unscoped', () => ({ findAll: async () => [{ organizationId: 10 }] }));
    stub(models.SocialAccount, 'unscoped', () => ({ findAll: async () => [{ organizationId: 11 }] }));
    stub(models.MarketingLearning, 'findAll', async () => [{ organizationId: 12 }, { organizationId: 10 }]);
    assert.deepEqual((await sch.organizationsToRefresh()).sort(), [10, 11, 12]);
  });
  test('every lookup failing is an empty list, not a crash', async () => {
    const boom = () => ({ findAll: async () => { throw new Error('down'); } });
    stub(models.GoogleAdAccount, 'unscoped', boom); stub(models.MetaAdAccount, 'unscoped', boom); stub(models.SocialAccount, 'unscoped', boom);
    stub(models.MarketingLearning, 'findAll', async () => { throw new Error('down'); });
    assert.deepEqual(await sch.organizationsToRefresh(), []);
  });
});

describe('assessing campaigns: one campaign or account that cannot be reached does not cost the others their results', () => {
  const googleDraft = (ws, over = {}) => h.row('google_campaign_drafts', { organization_id: ws.org, status: 'approved', google_campaign_id: `customers/1/campaigns/${h.unique()}`, approved_at: new Date(), created_by_user_id: ws.owner.id, ...over });
  const decided = (ws, targetType, targetId) => h.row('campaign_assessments', { organization_id: ws.org, platform: targetType.startsWith('google') ? 'google' : 'meta', target_type: targetType, target_id: targetId, verdict: 'BETTER', learnings_applied: 0, detail: '{}', learnings_updated_at: new Date(), assessed_at: new Date(), window_days: 14 });

  test('Google: a campaign whose account cannot be loaded is reported on its own; an already-judged campaign after it still comes back', async () => {
    const ws = await h.makeWorkspace();
    const first = await googleDraft(ws, { approved_at: new Date(Date.now() - 2 * 864e5) });
    const second = await googleDraft(ws, { approved_at: new Date(Date.now() - 864e5) });
    await decided(ws, 'google_campaign_draft', second);
    stub(googleIntel, 'loadAccount', async () => { throw new Error('This Google account is no longer connected.'); });
    const out = await learning.assessGoogleCampaigns(ws.org, ws.owner.id);
    assert.equal(out.assessed.length, 2);
    assert.deepEqual(out.assessed.find((r) => r.draftId === first), { draftId: first, error: 'This Google account is no longer connected.' });
    assert.equal(out.assessed.find((r) => r.draftId === second).verdict, 'BETTER');
  });

  test('Google: nothing to assess is an empty list (not an error)', async () => {
    const ws = await h.makeWorkspace();
    assert.deepEqual(await learning.assessGoogleCampaigns(ws.org, ws.owner.id), { assessed: [] });
  });

  test('Meta: a failure while settling one already-judged campaign does not stop the rest', async () => {
    const ws = await h.makeWorkspace();
    const basics = await h.makeMetaBasics(ws.org, ws.owner.id);
    const mk = (n) => h.row('campaign_drafts', { organization_id: ws.org, ad_account_id: basics.acct, status: 'created', meta_campaign_id: `m${n}${h.unique()}`, objective: 'OUTCOME_SALES', approved_at: new Date(Date.now() - (5 - n) * 864e5), name: `C${n}`, created_by_user_id: ws.owner.id });
    const a = await mk(1); const b = await mk(2);
    for (const id of [a, b]) await h.row('campaign_assessments', { organization_id: ws.org, platform: 'meta', target_type: 'meta_campaign_draft', target_id: id, verdict: 'BETTER', learnings_applied: 0, detail: '{}', assessed_at: new Date(), window_days: 14 });
    const realCount = models.LearningApplication.count;
    stub(models.LearningApplication, 'count', async (opts) => { if (opts && opts.where && opts.where.targetId === a) throw new Error('count failed'); return realCount.call(models.LearningApplication, opts); });
    const out = await learning.assessMetaCampaigns(ws.org, ws.owner.id);
    assert.equal(out.assessed.length, 2);
    assert.match(out.assessed.find((r) => r.draftId === a).error, /count failed/);
    assert.equal(out.assessed.find((r) => r.draftId === b).verdict, 'BETTER');
  });
});
