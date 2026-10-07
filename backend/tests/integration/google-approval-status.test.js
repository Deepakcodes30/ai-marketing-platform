const h = require('../helpers/db');
const fakeGoogle = require('../helpers/fakeGoogle');
const { test, describe, afterEach, after } = require('node:test');
const assert = require('node:assert/strict');
const { encrypt } = require('../../src/utils/tokenEncryption.util');
const b = require('../../src/services/googleCampaignBuilder.service');
const { Sequelize } = require('sequelize');

let g;
afterEach(() => { if (g) g.restore(); g = null; });
after(() => h.sequelize.close());

const setup = async (draftVals = {}) => {
  const ws = await h.makeWorkspace();
  await h.sequelize.query("UPDATE organizations SET country = 'India' WHERE id = ?", { replacements: [ws.org] });
  const acct = await h.row('google_ad_accounts', { organization_id: ws.org, connected_by_user_id: ws.owner.id, status: 'connected', google_customer_id: '1234567890', refresh_token: encrypt('refresh'), currency_code: 'INR' });
  const draft = await h.row('google_campaign_drafts', {
    organization_id: ws.org, ad_account_id: acct, created_by_user_id: ws.owner.id, name: `Search ${h.unique()}`, advertising_channel_type: 'SEARCH', daily_budget: 500, currency: 'INR',
    status: 'draft', end_date: new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10), contains_eu_political_advertising: false, ...draftVals,
  });
  const group = await h.row('google_campaign_draft_ad_groups', { campaign_draft_id: draft, name: `Group ${h.unique()}`, keywords: JSON.stringify([{ text: 'kw one', matchType: 'PHRASE' }]) });
  await h.row('google_campaign_draft_ads', { campaign_draft_ad_group_id: group, final_url: 'https://shop.test', headlines: JSON.stringify(['H one', 'H two', 'H three']), descriptions: JSON.stringify(['D one here', 'D two here']) });
  g = fakeGoogle.create();
  return { ws, draft };
};
const approve = (c) => b.approveDraft(c.ws.org, c.ws.owner.id, c.draft);
const stored = async (c) => (await h.models.GoogleCampaignDraft.findByPk(c.draft)).toJSON();
const AI_MAX = { choice: { enabled: true, textCustomization: false, finalUrlExpansion: false }, status: 'pending' };

describe('an approved Google draft is only "approved" when everything asked for is set up', () => {
  test('nothing extra requested: approved, no warning', async () => {
    const c = await setup(); const d = await approve(c);
    assert.equal(d.status, 'approved'); assert.equal(d.attention, null);
  });
  test('a setup that fails: the campaign is created and PAUSED, but the draft says it needs attention', async () => {
    const c = await setup({ ai_max: JSON.stringify(AI_MAX) });
    const d = await approve(c);
    assert.equal(d.status, 'approved_needs_attention');
    assert.ok(d.googleCampaignId, 'the campaign was created');
    assert.equal(g.account.objects.find((o) => o.path === 'campaigns').body.status, 'PAUSED');
    assert.match(d.attention.headline, /created successfully/); assert.match(d.attention.paused, /remains PAUSED/);
    assert.deepEqual(d.attention.items.map((i) => i.key), ['ai_max']);
    assert.ok(d.attention.items[0].detail.length > 0);
    assert.equal((await stored(c)).status, 'approved_needs_attention', 'saved, not only shown');
  });
  test('the retry endpoints still work for a draft that needs attention', async () => {
    const c = await setup({ ai_max: JSON.stringify(AI_MAX) }); await approve(c);
    const again = await b.retryAiMax(c.ws.org, c.ws.owner.id, c.draft); // still fails on this simulated account, but is accepted
    assert.equal(again.status, 'approved_needs_attention');
  });
  test('when the missing setup is fixed, the draft becomes plain approved', async () => {
    const c = await setup({ ai_max: JSON.stringify(AI_MAX) }); await approve(c);
    const row = await h.models.GoogleCampaignDraft.findByPk(c.draft);
    await row.update({ aiMax: { ...row.aiMax, status: 'configured', error: null } });
    await b.settleStatus(row);
    assert.equal((await stored(c)).status, 'approved');
  });
  test('the listing carries the warning too', async () => {
    const c = await setup({ ai_max: JSON.stringify(AI_MAX) }); await approve(c);
    const list = await b.listDrafts(c.ws.org, c.ws.owner.id);
    assert.equal(list.find((x) => x.id === c.draft).attention.items[0].key, 'ai_max');
  });
  test('a draft that needs attention can no longer be edited or rejected as if it were a draft', async () => {
    const c = await setup({ ai_max: JSON.stringify(AI_MAX) }); await approve(c);
    await assert.rejects(() => b.rejectDraft(c.ws.org, c.ws.owner.id, c.draft), (e) => e.statusCode === 400);
  });
});

describe('migration: existing approved drafts that are not fully set up are moved to needs-attention', () => {
  test('only approved drafts with a requested, unconfigured setup are moved', async () => {
    const mk = async (vals) => {
      const ws = await h.makeWorkspace();
      const acct = await h.row('google_ad_accounts', { organization_id: ws.org, connected_by_user_id: ws.owner.id, status: 'connected', google_customer_id: '1', refresh_token: encrypt('r'), currency_code: 'INR' });
      return h.row('google_campaign_drafts', { organization_id: ws.org, ad_account_id: acct, created_by_user_id: ws.owner.id, name: `D ${h.unique()}`, advertising_channel_type: 'SEARCH', daily_budget: 10, currency: 'INR', status: 'approved', google_campaign_id: 'customers/1/campaigns/9', ...vals });
    };
    const failedConv = await mk({ conversion_setup: JSON.stringify({ actions: [{ id: 1 }], status: 'failed' }) });
    const pendingConv = await mk({ conversion_setup: JSON.stringify({ actions: [{ id: 1 }], status: 'pending' }) });
    const okConv = await mk({ conversion_setup: JSON.stringify({ actions: [{ id: 1 }], status: 'configured' }) });
    const failedAi = await mk({ ai_max: JSON.stringify({ choice: { enabled: true }, status: 'failed' }) });
    const noSetup = await mk({});
    const noActions = await mk({ conversion_setup: JSON.stringify({ actions: [], status: 'pending' }) });
    const draftOne = await mk({ status: 'draft', google_campaign_id: null, conversion_setup: JSON.stringify({ actions: [{ id: 1 }], status: 'failed' }) });
    const m = require('../../src/db/migrations/20260101000122-google-draft-needs-attention-status');
    await m.up(h.sequelize.getQueryInterface(), Sequelize);
    const st = async (id) => (await h.models.GoogleCampaignDraft.findByPk(id)).status;
    assert.deepEqual(await Promise.all([failedConv, pendingConv, failedAi].map(st)), ['approved_needs_attention', 'approved_needs_attention', 'approved_needs_attention']);
    assert.deepEqual(await Promise.all([okConv, noSetup, noActions].map(st)), ['approved', 'approved', 'approved']);
    assert.equal(await st(draftOne), 'draft');
  });
});
