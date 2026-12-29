// Catalog sales on Meta (Advantage+ catalog ads): the platform reads the catalogs and product sets Meta lists for the ad account, the AI only chooses between real sets,
// a person's choice wins, and what is sent to Meta follows Meta's documented shape. Meta is the in-memory fake, which refuses a catalog request that breaks Meta's rules.
const h = require('../helpers/db');
const fake = require('../helpers/fakeMeta');
const { start } = require('../helpers/http');
const { test, describe, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const ai = require('../../src/services/ai');
const b = require('../../src/services/campaignBuilder.service');
const catalogs = require('../../src/services/metaCatalog.service');
const { Creative } = h.models;

let srv; let meta;
before(async () => { srv = await start(); });
after(async () => { await srv.close(); await h.sequelize.close(); });
const realGen = ai.generateText;
afterEach(() => { ai.generateText = realGen; if (meta) meta.restore(); meta = null; catalogs.clearCache(); });
const q = async (sql, rep = []) => (await h.sequelize.query(sql, { replacements: rep }))[0];

const SHOP = [{ id: 'cat1', name: 'Shop catalog', vertical: 'commerce', sets: [{ id: 'set_all', name: 'All products', count: 40 }, { id: 'set_bags', name: 'Bags', count: 12 }, { id: 'set_shoes', name: 'Shoes', count: 9 }] }];
const ONE_SET = [{ id: 'cat1', name: 'Shop catalog', vertical: 'commerce', sets: [{ id: 'set_all', name: 'All products', count: 40 }] }];

const answer = (pick, extra = {}) => JSON.stringify({
  name: 'Sale', objective: 'OUTCOME_SALES', budgetStrategy: 'ABO',
  decisionReasoning: { objectiveWhy: 'o', audienceWhy: 'a', creativeWhy: 'c', budgetWhy: 'b', risks: [] },
  adSets: [{ name: 'Cold', allocationPercent: 100, targeting: { geo_locations: { countries: ['IN'] }, age_min: 25, age_max: 45 }, placement: 'AUTOMATIC',
    ads: [{ name: 'A1', headline: 'H', primaryText: 'P', description: 'D', ctaType: 'SHOP_NOW', creativeSourceType: 'creative', creativeSourceId: pick, hookType: 'question', angle: 'benefit', offer: 'none' }] }],
  ...extra,
});
// `setPick` is what the AI answers when it is asked which product set to promote.
const generating = async ({ catalogsOn = SHOP, metaOpts = {}, over = {}, setPick = null, objective = 'OUTCOME_SALES' } = {}) => {
  const ws = await h.makeWorkspace();
  const basics = await h.makeMetaBasics(ws.org, ws.owner.id);
  meta = fake.create({ eligiblePages: [basics.pagePlatformId], catalogs: catalogsOn, ...metaOpts });
  const c = await Creative.create({ organizationId: ws.org, creativeType: 'social_post', prompt: 'p', aspectRatio: '1:1', status: 'completed', quality: { review: { status: 'ok', accepted: true, issues: [], score: 5 } }, imageUrl: 'https://img.example.test/g.png', reviewed: true });
  let asked = null;
  ai.generateText = async ({ system, prompt }) => {
    if (/product set of a store catalog/i.test(system || '')) { asked = prompt; if (setPick instanceof Error) throw setPick; return JSON.stringify(setPick || {}); }
    if (/building a concrete/i.test(system || '')) return answer(c.id, { objective });
    return '[]';
  };
  const end = new Date(Date.now() + 10 * 86400000).toISOString();
  const draft = await b.generateDraft(ws.org, ws.owner.id, { adAccountId: basics.acct, pageId: basics.page, goalDescription: 'Sell more backpacks', budgetType: 'DAILY', budgetAmount: 30000, specialAdCategory: 'NONE', endDate: end, adsPerAdSet: 1, ...over }).catch((e) => ({ error: e }));
  return { ws, basics, draft, asked: () => asked };
};

describe('generating a sales campaign: what it promotes', () => {
  test('one product set in the catalog: promoted, with the reason on the draft', async () => {
    const c = await generating({ catalogsOn: ONE_SET });
    assert.equal(c.draft.catalogId, 'cat1'); assert.equal(c.draft.productSetId, 'set_all'); assert.equal(c.draft.catalogName, 'Shop catalog');
    assert.equal(c.draft.catalogReason.source, 'rules'); assert.match(c.draft.catalogReason.lines.join(' '), /40 products/);
    assert.equal(c.asked(), null); // nothing to choose, so the AI is not asked
  });
  test('several sets: the AI chooses one of them for the goal and says why', async () => {
    const c = await generating({ setPick: { productSetId: 'set_bags', why: 'The goal is backpacks.' } });
    assert.equal(c.draft.productSetId, 'set_bags'); assert.equal(c.draft.catalogReason.source, 'ai'); assert.equal(c.draft.catalogReason.aiWhy, 'The goal is backpacks.');
    assert.match(c.asked(), /Sell more backpacks/); assert.match(c.asked(), /Bags \(12 products\)/);
  });
  test('an id the AI invents is never used: the set that holds everything is', async () => {
    const c = await generating({ setPick: { productSetId: 'set_made_up', why: 'x' } });
    assert.equal(c.draft.productSetId, 'set_all'); assert.equal(c.draft.catalogReason.source, 'rules');
  });
  test('an AI that fails does not fail the draft', async () => {
    const c = await generating({ setPick: new Error('AI down') });
    assert.equal(c.draft.productSetId, 'set_all');
  });
  test('the person names a product set: it wins, and the AI is not asked', async () => {
    const c = await generating({ over: { catalogId: 'cat1', productSetId: 'set_shoes' } });
    assert.equal(c.draft.productSetId, 'set_shoes'); assert.equal(c.draft.catalogReason.source, 'person'); assert.equal(c.asked(), null);
  });
  test('a catalog or set Meta did not list is refused, with a reason', async () => {
    const a = await generating({ over: { catalogId: 'nope' } }); assert.equal(a.draft.error.statusCode, 400); assert.match(a.draft.error.message, /not available to this ad account/);
    const s = await generating({ over: { catalogId: 'cat1', productSetId: 'nope' } }); assert.equal(s.draft.error.statusCode, 400); assert.match(s.draft.error.message, /not in the chosen catalog/);
  });
  test('turned off, or no catalog, or not a sales campaign: an ordinary campaign', async () => {
    for (const c of [await generating({ over: { useCatalog: false } }), await generating({ catalogsOn: null }), await generating({ objective: 'OUTCOME_TRAFFIC' })]) {
      assert.equal(c.draft.catalogId, null); assert.equal(c.draft.productSetId, null); assert.equal(c.draft.catalogReason, null);
    }
  });
  test('a catalog empty of products is not offered', async () => {
    const c = await generating({ catalogsOn: [{ id: 'cat2', name: 'Empty', vertical: 'commerce', sets: [{ id: 's', name: 'All products', count: 0 }] }] });
    assert.equal(c.draft.catalogId, null);
  });
  test('Meta unreadable: an ordinary campaign when the platform chose, a clear error when the person asked', async () => {
    const auto = await generating({ metaOpts: { catalogFails: true } }); assert.equal(auto.draft.catalogId, null);
    const asked = await generating({ metaOpts: { catalogFails: true }, over: { useCatalog: true } }); assert.equal(asked.draft.error.statusCode, 502);
    const none = await generating({ catalogsOn: null, over: { useCatalog: true } }); assert.equal(none.draft.error.statusCode, 400); assert.match(none.draft.error.message, /No product catalog/);
  });
  test('a Special Ad Category campaign never uses a catalog; asking for one is refused', async () => {
    const auto = await generating({ over: { specialAdCategory: 'HOUSING' } }); assert.equal(auto.draft.catalogId, null);
    const asked = await generating({ over: { specialAdCategory: 'HOUSING', useCatalog: true } }); assert.equal(asked.draft.error.statusCode, 400);
  });
});

// ---------------------------------------------------------------- the endpoints
const call = (c, method, path, body) => srv.call(method, `/organizations/${c.ws.org}${path}`, { token: c.ws.owner.token, body });
describe('listing and editing', () => {
  test('the catalogs of an ad account, with their product sets', async () => {
    const c = await generating({ catalogsOn: SHOP });
    const r = await call(c, 'GET', `/campaign-drafts-catalogs?adAccountId=${c.basics.acct}`);
    assert.equal(r.status, 200); assert.equal(r.json.data.catalogs[0].productSets.length, 3); assert.equal(r.json.data.catalogs[0].productSets[1].productCount, 12);
  });
  test('an editor can switch the product set, and it says it was the person', async () => {
    const c = await generating({ catalogsOn: SHOP, over: { useCatalog: false } });
    const id = c.draft.id; await q("UPDATE campaign_drafts SET objective = 'OUTCOME_SALES' WHERE id = ?", [id]);
    const r = await call(c, 'PATCH', `/campaign-drafts/${id}/catalog`, { catalogId: 'cat1', productSetId: 'set_shoes' });
    assert.equal(r.status, 200); assert.equal(r.json.data.draft.productSetId, 'set_shoes'); assert.equal(r.json.data.draft.catalogReason.source, 'person');
  });
  test('turning catalog ads off clears everything about them', async () => {
    const c = await generating({ catalogsOn: ONE_SET });
    const r = await call(c, 'PATCH', `/campaign-drafts/${c.draft.id}/catalog`, { useCatalog: false });
    assert.equal(r.json.data.draft.catalogId, null); assert.equal(r.json.data.draft.productSetName, null); assert.equal(r.json.data.draft.catalogReason, null);
  });
  test('refused: not a sales campaign, an unknown set, an approved draft, a viewer', async () => {
    const c = await generating({ catalogsOn: SHOP, objective: 'OUTCOME_TRAFFIC' });
    const id = c.draft.id;
    assert.equal((await call(c, 'PATCH', `/campaign-drafts/${id}/catalog`, { productSetId: 'set_bags' })).status, 400);
    await q("UPDATE campaign_drafts SET objective = 'OUTCOME_SALES' WHERE id = ?", [id]);
    assert.equal((await call(c, 'PATCH', `/campaign-drafts/${id}/catalog`, { catalogId: 'cat1', productSetId: 'zzz' })).status, 400);
    const viewer = await h.makeUser(); await h.addMember(c.ws.org, viewer.id, 'viewer');
    assert.equal((await srv.call('PATCH', `/organizations/${c.ws.org}/campaign-drafts/${id}/catalog`, { token: viewer.token, body: { useCatalog: false } })).status, 403);
    await q("UPDATE campaign_drafts SET status = 'created' WHERE id = ?", [id]);
    assert.equal((await call(c, 'PATCH', `/campaign-drafts/${id}/catalog`, { useCatalog: false })).status, 400);
  });
});

// ---------------------------------------------------------------- approval: what Meta receives
const posts = (kind) => meta.state.posts.filter((p) => p.kind === kind).map((p) => p.params);
const approvable = async ({ vals = {}, catalogsOn = SHOP, withCatalog = true } = {}) => {
  const ws = await h.makeWorkspace({ website: 'https://brand.example.com' });
  const basics = await h.makeMetaBasics(ws.org, ws.owner.id);
  await q('UPDATE meta_ad_accounts SET primary_pixel_id = ? WHERE id = ?', ['px_1', basics.acct]);
  const catalogVals = withCatalog ? { catalog_id: 'cat1', catalog_name: 'Shop catalog', product_set_id: 'set_bags', product_set_name: 'Bags' } : {};
  const draft = await h.makeMetaDraft({ org: ws.org, owner: ws.owner, basics, sets: 1, ads: 1, vals: { objective: 'OUTCOME_SALES', ...catalogVals, ...vals } });
  await q("UPDATE campaign_draft_ad_sets SET optimization_goal = 'OFFSITE_CONVERSIONS' WHERE campaign_draft_id = ?", [draft]);
  meta = fake.create({ eligiblePages: [basics.pagePlatformId], catalogs: catalogsOn });
  return { ws, basics, draft };
};
const approve = (c) => b.approveDraft(c.ws.org, c.ws.owner.id, c.draft);

describe('approval: what is sent to Meta', () => {
  test('the campaign names the catalog, the ad set the product set (with the pixel), the creative a template for the same set', async () => {
    const c = await approvable(); await approve(c);
    assert.deepEqual(JSON.parse(posts('campaigns')[0].promoted_object), { product_catalog_id: 'cat1' });
    assert.equal(posts('campaigns')[0].objective, 'OUTCOME_SALES');
    assert.deepEqual(JSON.parse(posts('adsets')[0].promoted_object), { pixel_id: 'px_1', custom_event_type: 'PURCHASE', product_set_id: 'set_bags' });
    const cr = posts('adcreatives')[0]; const spec = JSON.parse(cr.object_story_spec);
    assert.equal(cr.product_set_id, 'set_bags'); assert.equal(spec.template_data.name, '{{product.name}}'); assert.equal(spec.template_data.message, 'Body');
    assert.equal(spec.template_data.link, 'https://brand.example.com'); assert.deepEqual(spec.template_data.call_to_action, { type: 'LEARN_MORE' }); assert.equal(spec.template_data.multi_share_end_card, false);
    assert.ok(!('link_data' in spec) && !('photo_data' in spec));
    assert.ok(posts('adcreatives').every((p) => !('image_url' in p)));
  });
  test('everything is still created paused', async () => { const c = await approvable(); await approve(c); meta.assertAllPaused(); assert.equal(meta.state.objects.filter((o) => o.kind === 'ads').length, 1); });
  test('a draft with no catalog is sent exactly as before', async () => {
    const c = await approvable({ withCatalog: false }); await approve(c);
    assert.ok(!('promoted_object' in posts('campaigns')[0])); assert.ok(!('product_set_id' in JSON.parse(posts('adsets')[0].promoted_object))); assert.ok(!('product_set_id' in posts('adcreatives')[0]));
    assert.ok('link_data' in JSON.parse(posts('adcreatives')[0].object_story_spec));
  });
  test('a product set that has been emptied or removed stops the approval before anything is created', async () => {
    const c = await approvable({ catalogsOn: [{ id: 'cat1', name: 'Shop catalog', vertical: 'commerce', sets: [{ id: 'set_bags', name: 'Bags', count: 0 }] }] });
    await assert.rejects(approve(c), (e) => e.statusCode === 400 && /has no products in it now\. Nothing was created on Meta/.test(e.message));
    assert.equal(meta.state.posts.length, 0);
    const gone = await approvable({ catalogsOn: ONE_SET });
    await assert.rejects(approve(gone), (e) => e.statusCode === 400 && /could not be found on Meta\. Nothing was created/.test(e.message));
    assert.equal(meta.state.posts.length, 0);
  });
});
