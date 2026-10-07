const h = require('../helpers/db');
const fake = require('../helpers/fakeMeta');
const { start } = require('../helpers/http');
const { test, describe, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const b = require('../../src/services/campaignBuilder.service');
const ai = require('../../src/services/ai');

let meta; let srv;
before(async () => { srv = await start(); });
afterEach(() => { if (meta) meta.restore(); meta = null; });
after(async () => { await srv.close(); await h.sequelize.close(); });

const realGenerate = ai.generateText;
afterEach(() => { ai.generateText = realGenerate; });

// What a model might say - including the things it is no longer allowed to decide.
const aiAnswer = (creativeId, over = {}) => JSON.stringify({
  name: 'Diwali sale', objective: 'OUTCOME_TRAFFIC', budgetStrategy: 'ABO',
  budgetType: 'LIFETIME',
  adSets: [
    { name: 'Cold', dailyBudget: 20000, allocationPercent: 60, targeting: { geo_locations: { countries: ['IN'] }, age_min: 25, age_max: 45 }, placement: 'AUTOMATIC',
      ads: [{ name: 'A1', headline: 'H', primaryText: 'P', description: 'D', ctaType: 'LEARN_MORE', creativeSourceType: 'creative', creativeSourceId: creativeId, hookType: 'question', angle: 'benefit', offer: 'none' }] },
    { name: 'Retargeting', dailyBudget: 15000, allocationPercent: 40, targeting: { geo_locations: { countries: ['IN'] } }, placement: 'AUTOMATIC',
      ads: [{ name: 'A2', headline: 'H2', primaryText: 'P2', description: 'D2', ctaType: 'LEARN_MORE', creativeSourceType: 'creative', creativeSourceId: creativeId, hookType: 'question', angle: 'benefit', offer: 'none' }] },
  ],
  ...over,
});

const generate = async ({ type = 'DAILY', amount = 30000, answer = aiAnswer } = {}) => {
  const ws = await h.makeWorkspace();
  const basics = await h.makeMetaBasics(ws.org, ws.owner.id);
  meta = fake.create({ eligiblePages: [basics.pagePlatformId] });
  ai.generateText = async ({ system }) => (/building a concrete/i.test(system || '') ? answer(basics.creative) : '[]');
  const end = new Date(Date.now() + 10 * 86400000).toISOString();
  const draft = await b.generateDraft(ws.org, ws.owner.id, { adAccountId: basics.acct, pageId: basics.page, goalDescription: 'Sell more diyas', budgetType: type, budgetAmount: amount, specialAdCategory: 'NONE', endDate: end, adsPerAdSet: 1 });
  const full = await h.models.CampaignDraft.findByPk(draft.id, { include: [{ model: h.models.CampaignDraftAdSet, as: 'adSets' }] });
  return { ws, basics, draft: full };
};
const money = (d) => d.adSets.map((a) => Number(a.budgetAmount));

describe('the person decides the budget type and amount; the AI only decides the split', () => {
  test('DAILY 30,000: the AI answered LIFETIME and gave money amounts, and both are ignored', async () => {
    const { draft } = await generate({ type: 'DAILY', amount: 30000 });
    assert.equal(draft.budgetType, 'DAILY');
    assert.equal(Number(draft.budgetAmount), 30000);
    assert.deepEqual(money(draft), [18000, 12000]);
    assert.deepEqual(draft.adSets.map((a) => Number(a.allocationPercent)), [60, 40]);
  });
  test('LIFETIME stays LIFETIME even when the AI says DAILY', async () => {
    const { draft } = await generate({ type: 'LIFETIME', amount: 50000, answer: (c) => aiAnswer(c, { budgetType: 'DAILY' }) });
    assert.equal(draft.budgetType, 'LIFETIME');
    assert.equal(Number(draft.budgetAmount), 50000);
    assert.deepEqual(money(draft), [30000, 20000]);
  });
  test('the AI\'s money amounts (35,000 against a 30,000 budget) can never exceed the budget', async () => {
    const { draft } = await generate({ type: 'DAILY', amount: 30000 });
    assert.equal(money(draft).reduce((a, x) => a + x, 0), 30000);
  });
  test('percentages that add to 120 are normalised to 100 and the money still adds up exactly', async () => {
    const { draft } = await generate({ amount: 30000, answer: (c) => JSON.parse(aiAnswer(c)) && aiAnswer(c).replace('"allocationPercent":60', '"allocationPercent":70').replace('"allocationPercent":40', '"allocationPercent":50') });
    assert.equal(money(draft).reduce((a, x) => a + x, 0), 30000);
    assert.equal(draft.adSets.reduce((a, x) => a + Number(x.allocationPercent), 0), 100);
  });
  test('no percentages at all: equal split, never a guess and never a crash', async () => {
    const { draft } = await generate({ amount: 1000, answer: (c) => aiAnswer(c).replaceAll(/"allocationPercent":\d+,/g, '') });
    assert.deepEqual(money(draft), [500, 500]);
  });
  test('an amount that does not divide evenly still adds up to the cent', async () => {
    const { draft } = await generate({ amount: 100.01, answer: (c) => aiAnswer(c).replace('"allocationPercent":60', '"allocationPercent":50').replace('"allocationPercent":40', '"allocationPercent":50') });
    assert.equal(Math.round(money(draft).reduce((a, x) => a + x, 0) * 100), 10001);
  });
});

describe('the API demands an explicit choice', () => {
  let ws; let basics;
  before(async () => { ws = await h.makeWorkspace(); basics = await h.makeMetaBasics(ws.org, ws.owner.id); });
  const body = (o = {}) => ({ adAccountId: basics.acct, pageId: basics.page, goalDescription: 'Sell more diyas', budgetAmount: 1000, specialAdCategory: 'NONE', endDate: new Date(Date.now() + 10 * 86400000).toISOString(), ...o });
  test('no budget type is refused (nothing is assumed)', async () => {
    const r = await srv.call('POST', `/organizations/${ws.org}/campaign-drafts/generate`, { token: ws.owner.token, body: body() });
    assert.ok([400, 422].includes(r.status), String(r.status));
    assert.match(r.text, /budget type/i);
  });
  test('an invalid budget type is refused', async () => {
    const r = await srv.call('POST', `/organizations/${ws.org}/campaign-drafts/generate`, { token: ws.owner.token, body: body({ budgetType: 'WEEKLY' }) });
    assert.ok([400, 422].includes(r.status));
  });
  test('a budget of zero or less is refused', async () => {
    for (const budgetAmount of [0, -100]) assert.ok([400, 422].includes((await srv.call('POST', `/organizations/${ws.org}/campaign-drafts/generate`, { token: ws.owner.token, body: body({ budgetType: 'DAILY', budgetAmount }) })).status));
  });
});

describe('editing the shares and the budget', () => {
  const edit = (ws, draftId, path, body) => srv.call('PATCH', `/organizations/${ws.org}/campaign-drafts/${path.replace('{id}', draftId)}`, { token: ws.owner.token, body });

  test('changing one ad set\'s share rebalances the others and recalculates every amount exactly', async () => {
    const { ws, draft } = await generate({ amount: 30000 });
    const first = draft.adSets.sort((a, c) => a.id - c.id)[0];
    const r = await srv.call('PATCH', `/organizations/${ws.org}/campaign-drafts/ad-sets/${first.id}`, { token: ws.owner.token, body: { allocationPercent: 75 } });
    assert.equal(r.status, 200, r.text);
    const after = await h.models.CampaignDraftAdSet.findAll({ where: { campaignDraftId: draft.id }, order: [['id', 'ASC']] });
    assert.deepEqual(after.map((a) => Number(a.allocationPercent)), [75, 25]);
    assert.deepEqual(after.map((a) => Number(a.budgetAmount)), [22500, 7500]);
    const d = await h.models.CampaignDraft.findByPk(draft.id);
    assert.equal(Number(d.budgetAmount), 30000, 'editing a share never changes the campaign budget');
    assert.equal(d.budgetType, 'DAILY');
  });
  test('a money amount can no longer be written to an ad set directly', async () => {
    const { ws, draft } = await generate({ amount: 30000 });
    const r = await srv.call('PATCH', `/organizations/${ws.org}/campaign-drafts/ad-sets/${draft.adSets[0].id}`, { token: ws.owner.token, body: { dailyBudget: 99999 } });
    assert.ok([400, 422].includes(r.status));
    assert.deepEqual(money(await h.models.CampaignDraft.findByPk(draft.id, { include: [{ model: h.models.CampaignDraftAdSet, as: 'adSets' }] })).reduce((a, x) => a + x, 0), 30000);
  });
  test('shares of 0, over 100, or 100 for one of two are refused and nothing changes', async () => {
    const { ws, draft } = await generate({ amount: 30000 });
    for (const v of [0, 101, 100, -5]) {
      const r = await srv.call('PATCH', `/organizations/${ws.org}/campaign-drafts/ad-sets/${draft.adSets[0].id}`, { token: ws.owner.token, body: { allocationPercent: v } });
      assert.ok([400, 422].includes(r.status), `${v} -> ${r.status}`);
    }
    const after = await h.models.CampaignDraftAdSet.findAll({ where: { campaignDraftId: draft.id }, order: [['id', 'ASC']] });
    assert.deepEqual(after.map((a) => Number(a.budgetAmount)), [18000, 12000]);
  });
  test('changing the budget amount re-splits it using the same shares', async () => {
    const { ws, draft } = await generate({ amount: 30000 });
    const r = await edit(ws, draft.id, '{id}/budget', { budgetAmount: 10000 });
    assert.equal(r.status, 200, r.text);
    const after = await h.models.CampaignDraftAdSet.findAll({ where: { campaignDraftId: draft.id }, order: [['id', 'ASC']] });
    assert.deepEqual(after.map((a) => Number(a.budgetAmount)), [6000, 4000]);
  });
  test('changing the budget type is the person\'s call and keeps the amount', async () => {
    const { ws, draft } = await generate({ type: 'DAILY', amount: 30000 });
    const r = await edit(ws, draft.id, '{id}/budget', { budgetType: 'LIFETIME' });
    assert.equal(r.status, 200, r.text);
    const d = await h.models.CampaignDraft.findByPk(draft.id);
    assert.equal(d.budgetType, 'LIFETIME');
    assert.equal(Number(d.budgetAmount), 30000);
  });
  test('an empty or invalid budget edit is refused', async () => {
    const { ws, draft } = await generate({ amount: 30000 });
    for (const body of [{}, { budgetType: 'WEEKLY' }, { budgetAmount: 0 }, { budgetAmount: -1 }]) assert.ok([400, 422].includes((await edit(ws, draft.id, '{id}/budget', body)).status), JSON.stringify(body));
  });
  test('a budget so small an ad set falls below Meta\'s minimum is refused and nothing changes', async () => {
    const { ws, draft } = await generate({ amount: 30000 });
    const r = await edit(ws, draft.id, '{id}/budget', { budgetAmount: 1 }); // 0.60 + 0.40, minimum is 1.00 each
    assert.equal(r.status, 400, r.text);
    assert.equal(Number((await h.models.CampaignDraft.findByPk(draft.id)).budgetAmount), 30000);
  });
  test('only editors of that organization can change a budget', async () => {
    const { ws, draft } = await generate({ amount: 30000 });
    const stranger = await h.makeWorkspace();
    const viewer = await ws.withRole('viewer');
    for (const token of [stranger.owner.token, viewer.token]) {
      const r = await srv.call('PATCH', `/organizations/${ws.org}/campaign-drafts/${draft.id}/budget`, { token, body: { budgetAmount: 1 } });
      assert.ok([403, 404].includes(r.status), String(r.status));
    }
  });
  test('an approved draft can no longer be edited', async () => {
    const { ws, draft } = await generate({ amount: 30000 });
    await h.sequelize.query("UPDATE campaign_drafts SET status = 'created' WHERE id = ?", { replacements: [draft.id] });
    assert.equal((await edit(ws, draft.id, '{id}/budget', { budgetAmount: 500 })).status, 400);
  });
});

describe('what is sent to Meta matches what the person chose', () => {
  test('DAILY + ABO: each ad set gets its daily share, no campaign budget', async () => {
    const { ws, draft } = await generate({ type: 'DAILY', amount: 30000 });
    await b.approveDraft(ws.org, ws.owner.id, draft.id);
    const adsets = meta.state.posts.filter((p) => p.kind === 'adsets');
    assert.deepEqual(adsets.map((p) => p.params.daily_budget).sort(), [1200000, 1800000]);
    assert.equal(adsets.some((p) => p.params.lifetime_budget !== undefined), false);
    assert.equal(meta.state.posts.find((p) => p.kind === 'campaigns').params.daily_budget, undefined);
  });
  test('LIFETIME + ABO: each ad set gets its lifetime share, never a daily one', async () => {
    const { ws, draft } = await generate({ type: 'LIFETIME', amount: 50000 });
    await b.approveDraft(ws.org, ws.owner.id, draft.id);
    const adsets = meta.state.posts.filter((p) => p.kind === 'adsets');
    assert.deepEqual(adsets.map((p) => p.params.lifetime_budget).sort(), [2000000, 3000000]);
    assert.equal(adsets.some((p) => p.params.daily_budget !== undefined), false);
  });
  test('CBO: the campaign pool is exactly the person\'s amount', async () => {
    const { ws, draft } = await generate({ type: 'DAILY', amount: 30000, answer: (c) => aiAnswer(c, { budgetStrategy: 'CBO' }) });
    await b.approveDraft(ws.org, ws.owner.id, draft.id);
    const campaign = meta.state.posts.find((p) => p.kind === 'campaigns');
    assert.equal(campaign.params.daily_budget, 3000000);
    assert.equal(meta.state.posts.filter((p) => p.kind === 'adsets').some((p) => p.params.daily_budget !== undefined), false);
  });
  test('ad sets that add up to more than the budget are refused before anything is created', async () => {
    const { ws, draft } = await generate({ type: 'DAILY', amount: 30000 });
    await h.sequelize.query('UPDATE campaign_draft_ad_sets SET budget_amount = 20000 WHERE campaign_draft_id = ?', { replacements: [draft.id] }); // 40,000 against 30,000
    await assert.rejects(() => b.approveDraft(ws.org, ws.owner.id, draft.id), /more than the campaign budget/);
    assert.equal(meta.count('campaigns'), 0);
  });
});
