const h = require('../helpers/db');
const fake = require('../helpers/fakeMeta');
const { test, describe, before, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const b = require('../../src/services/campaignBuilder.service');

let meta;
beforeEach(() => { meta = null; });
afterEach(() => { if (meta) meta.restore(); });
after(() => h.sequelize.close());

// A workspace, its connected Meta basics and one draft. `eligible` controls whether Meta lists the Page as usable.
const setup = async ({ orgVals, draftVals, sets, ads, eligible = true, accountVals } = {}) => {
  const ws = await h.makeWorkspace(orgVals);
  const basics = await h.makeMetaBasics(ws.org, ws.owner.id);
  if (accountVals) await h.sequelize.query('UPDATE meta_ad_accounts SET primary_pixel_id = ? WHERE id = ?', { replacements: [accountVals.primaryPixelId, basics.acct] });
  const draft = await h.makeMetaDraft({ org: ws.org, owner: ws.owner, basics, sets, ads, vals: draftVals });
  meta = fake.create({ eligiblePages: eligible ? [basics.pagePlatformId] : [] });
  return { ws, basics, draft };
};
const approve = (ws, draft) => b.approveDraft(ws.org, ws.owner.id, draft);
const statusOf = async (draft) => (await h.models.CampaignDraft.findByPk(draft)).status;

describe('Meta approval: what gets created', () => {
  test('creates exactly one campaign, every ad set, creative and ad - all PAUSED', async () => {
    const { ws, draft } = await setup();
    await approve(ws, draft);
    assert.deepEqual(meta.counts(), { campaigns: 1, adsets: 2, adcreatives: 4, ads: 4 });
    for (const o of meta.state.objects.filter((x) => x.kind !== 'adcreatives')) assert.equal(o.status, 'PAUSED', `${o.kind} must be created paused`);
    assert.equal(await statusOf(draft), 'created');
  });

  test('every ad set is attached to the campaign that was just created, every ad to its ad set', async () => {
    const { ws, draft } = await setup();
    await approve(ws, draft);
    const campaign = meta.state.objects.find((o) => o.kind === 'campaigns');
    const adSets = meta.state.objects.filter((o) => o.kind === 'adsets');
    assert.ok(adSets.every((a) => a.parent === campaign.id));
    const ads = meta.state.objects.filter((o) => o.kind === 'ads');
    assert.ok(ads.every((a) => adSets.some((s) => s.id === a.parent)));
    assert.equal(adSets.filter((s) => ads.filter((a) => a.parent === s.id).length === 2).length, 2);
  });

  test('the real Meta IDs are saved on the draft, its ad sets and its ads', async () => {
    const { ws, draft } = await setup();
    await approve(ws, draft);
    const saved = await h.models.CampaignDraft.findByPk(draft, { include: [{ model: h.models.CampaignDraftAdSet, as: 'adSets', include: [{ model: h.models.CampaignDraftAd, as: 'ads' }] }] });
    assert.ok(saved.metaCampaignId);
    for (const s of saved.adSets) { assert.ok(s.metaAdSetId); for (const a of s.ads) { assert.ok(a.metaAdId); assert.ok(a.metaCreativeId); } }
  });

  test('ABO sends each ad set its own budget (in minor units) and no campaign budget', async () => {
    const { ws, draft } = await setup({ draftVals: { budget_strategy: 'ABO' } });
    await approve(ws, draft);
    const campaignPost = meta.state.posts.find((p) => p.kind === 'campaigns');
    assert.equal(campaignPost.params.daily_budget, undefined);
    for (const p of meta.state.posts.filter((x) => x.kind === 'adsets')) assert.equal(p.params.daily_budget, 2000);
  });

  test('CBO sends one pooled campaign budget and no ad set budgets', async () => {
    const { ws, draft } = await setup({ draftVals: { budget_strategy: 'CBO' } });
    await approve(ws, draft);
    assert.equal(meta.state.posts.find((p) => p.kind === 'campaigns').params.daily_budget, 4000);
    for (const p of meta.state.posts.filter((x) => x.kind === 'adsets')) assert.equal(p.params.daily_budget, undefined);
  });

  test('a campaign with a lifetime budget uses lifetime_budget, never both kinds', async () => {
    const { ws, draft } = await setup({ draftVals: { budget_strategy: 'CBO', budget_type: 'LIFETIME' } });
    await approve(ws, draft);
    const p = meta.state.posts.find((x) => x.kind === 'campaigns').params;
    assert.ok(p.lifetime_budget); assert.equal(p.daily_budget, undefined);
  });
});

describe('Meta approval: refused before anything is created', () => {
  const refused = async (ctx, pattern) => {
    await assert.rejects(() => approve(ctx.ws, ctx.draft), pattern);
    assert.equal(meta.state.posts.length, 0, 'nothing may be written to Meta');
  };

  test('a Page Meta does not allow for this ad account', async () => refused(await setup({ eligible: false }), /not available for this ad account/));
  test('no website on the organisation', async () => refused(await setup({ orgVals: { website: null } }), /no website/));
  test('an end date less than 24 hours away', async () => {
    // Today (UTC): the platform runs a campaign through the END of its end date, so today's end is always under 24 hours away - at any time of day. (now + 6h used to land on tomorrow after 18:00 UTC.)
    const soon = new Date().toISOString().slice(0, 10);
    await refused(await setup({ draftVals: { end_date: soon } }), /end date is no longer far enough/);
  });
  test('an end date already in the past', async () => refused(await setup({ draftVals: { end_date: '2020-01-01' } }), /end date/));
  test('a creative whose image is missing', async () => {
    const ctx = await setup();
    await h.sequelize.query('UPDATE creatives SET image_url = NULL WHERE id = ?', { replacements: [ctx.basics.creative] });
    await refused(ctx, /can't be turned into a real ad|missing/);
  });
  test('a creative that no longer exists', async () => {
    const ctx = await setup();
    await h.sequelize.query('DELETE FROM creatives WHERE id = ?', { replacements: [ctx.basics.creative] });
    await refused(ctx, /./);
  });
  test('a Page that has been disconnected', async () => {
    const ctx = await setup();
    await h.sequelize.query("UPDATE social_accounts SET status = 'disconnected' WHERE id = ?", { replacements: [ctx.basics.page] }).catch(() => h.sequelize.query("UPDATE social_accounts SET status = 'revoked' WHERE id = ?", { replacements: [ctx.basics.page] }));
    await refused(ctx, /no longer connected|Page/);
  });
  test('a draft with no Page on record', async () => refused(await setup({ draftVals: { page_id: null } }), /no Page on record/));
  test('a special-category campaign when the organisation\'s country cannot be resolved', async () => {
    await refused(await setup({ orgVals: { country: 'Atlantis' }, draftVals: { special_ad_category: 'HOUSING' } }), /requires a real country/);
  });

  describe('objective and pixel', () => {
    test('a Sales campaign with no pixel chosen never reaches Meta', async () => {
      await refused(await setup({ draftVals: { objective: 'OUTCOME_SALES' } }), /no primary Pixel/);
    });
    test('an ad set optimising for something its objective does not allow', async () => {
      const ctx = await setup({ draftVals: { objective: 'OUTCOME_TRAFFIC' } });
      await h.sequelize.query("UPDATE campaign_draft_ad_sets SET optimization_goal = 'POST_ENGAGEMENT' WHERE campaign_draft_id = ?", { replacements: [ctx.draft] });
      await refused(ctx, /not valid for objective/);
    });
    test('a billing event the objective does not allow', async () => {
      const ctx = await setup();
      await h.sequelize.query("UPDATE campaign_draft_ad_sets SET billing_event = 'LINK_CLICKS' WHERE campaign_draft_id = ?", { replacements: [ctx.draft] });
      await refused(ctx, /billing_event/);
    });
  });

  describe('budget', () => {
    test('an ad set budget edited below Meta\'s minimum', async () => {
      const ctx = await setup();
      await h.sequelize.query('UPDATE campaign_draft_ad_sets SET budget_amount = 0.5 WHERE campaign_draft_id = ? LIMIT 1', { replacements: [ctx.draft] });
      await refused(ctx, /below Meta's minimum/);
    });
    test('a CBO campaign whose pooled budget is below the minimum', async () => {
      const ctx = await setup({ draftVals: { budget_strategy: 'CBO' } });
      await h.sequelize.query('UPDATE campaign_drafts SET budget_amount = 0.6 WHERE id = ?', { replacements: [ctx.draft] });
      await h.sequelize.query('UPDATE campaign_draft_ad_sets SET budget_amount = 0.3 WHERE campaign_draft_id = ?', { replacements: [ctx.draft] });
      await refused(ctx, /total budget/);
    });
    test('a budget exactly at the minimum is accepted', async () => {
      const ctx = await setup();
      await h.sequelize.query('UPDATE campaign_draft_ad_sets SET budget_amount = 1 WHERE campaign_draft_id = ?', { replacements: [ctx.draft] });
      await approve(ctx.ws, ctx.draft);
      assert.equal(meta.count('campaigns'), 1);
    });
  });
});

describe('Meta approval: special ad categories reach Meta sanitised', () => {
  test('a housing campaign sends no age, gender or interest targeting', async () => {
    const ctx = await setup({ draftVals: { special_ad_category: 'HOUSING' } });
    await h.sequelize.query('UPDATE campaign_draft_ad_sets SET targeting = ? WHERE campaign_draft_id = ?', { replacements: [JSON.stringify({ geo_locations: { countries: ['US'] }, age_min: 25, age_max: 40, genders: [1], interests: [{ id: '1' }] }), ctx.draft] });
    await approve(ctx.ws, ctx.draft);
    for (const p of meta.state.posts.filter((x) => x.kind === 'adsets')) {
      const t = JSON.parse(p.params.targeting);
      for (const k of ['age_min', 'age_max', 'genders', 'interests']) assert.ok(!(k in t), `${k} must not be sent`);
      assert.deepEqual(t.geo_locations, { countries: ['US'] });
    }
    const campaign = meta.state.posts.find((x) => x.kind === 'campaigns').params;
    assert.deepEqual(JSON.parse(campaign.special_ad_categories), ['HOUSING']);
    assert.ok(campaign.special_ad_category_country);
  });
  test('a campaign with no category declares none', async () => {
    const ctx = await setup();
    await approve(ctx.ws, ctx.draft);
    assert.deepEqual(JSON.parse(meta.state.posts.find((x) => x.kind === 'campaigns').params.special_ad_categories), []);
  });
});

describe('Meta approval: who may do it', () => {
  test('only an owner can approve', async () => {
    const ctx = await setup();
    for (const role of ['admin', 'editor', 'viewer']) {
      const user = await ctx.ws.withRole(role);
      await assert.rejects(() => b.approveDraft(ctx.ws.org, user.id, ctx.draft), (e) => e.statusCode === 403, role);
    }
    assert.equal(meta.state.posts.length, 0);
  });
  test('someone outside the organisation cannot even tell the draft exists', async () => {
    const ctx = await setup();
    const stranger = await h.makeUser();
    await assert.rejects(() => b.approveDraft(ctx.ws.org, stranger.id, ctx.draft), (e) => e.statusCode === 404);
    assert.equal(meta.state.posts.length, 0);
  });
  test('an owner of another organisation cannot approve this one\'s draft through their own organisation', async () => {
    const ctx = await setup();
    const other = await h.makeWorkspace();
    await assert.rejects(() => b.approveDraft(other.org, other.owner.id, ctx.draft), (e) => e.statusCode === 404);
    assert.equal(meta.state.posts.length, 0);
  });
  test('an approved draft cannot be approved into a second campaign', async () => {
    const ctx = await setup();
    await approve(ctx.ws, ctx.draft);
    await approve(ctx.ws, ctx.draft); // replay: served from the idempotency record
    assert.equal(meta.count('campaigns'), 1);
  });
  test('a rejected draft cannot be approved', async () => {
    const ctx = await setup();
    await b.rejectDraft(ctx.ws.org, ctx.ws.owner.id, ctx.draft);
    await assert.rejects(() => approve(ctx.ws, ctx.draft), /already been processed/);
    assert.equal(meta.state.posts.length, 0);
  });
});
