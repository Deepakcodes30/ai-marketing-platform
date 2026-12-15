const h = require('../helpers/db');
const fake = require('../helpers/fakeMeta');
const { test, describe, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const b = require('../../src/services/campaignBuilder.service');
const ai = require('../../src/services/ai');

let meta;
const realGenerate = ai.generateText;
afterEach(() => { if (meta) meta.restore(); meta = null; ai.generateText = realGenerate; });
after(() => h.sequelize.close());

const conversionDraft = async ({ objective = 'OUTCOME_LEADS', leadEvent = 'SCHEDULE', metaOpts = {} } = {}) => {
  const ws = await h.makeWorkspace();
  const basics = await h.makeMetaBasics(ws.org, ws.owner.id);
  await h.sequelize.query('UPDATE meta_ad_accounts SET primary_pixel_id = ? WHERE id = ?', { replacements: [`px${h.unique()}`, basics.acct] });
  const draft = await h.makeMetaDraft({ org: ws.org, owner: ws.owner, basics, vals: { objective, lead_event_type: objective === 'OUTCOME_LEADS' ? leadEvent : null } });
  await h.sequelize.query("UPDATE campaign_draft_ad_sets SET optimization_goal = 'OFFSITE_CONVERSIONS' WHERE campaign_draft_id = ?", { replacements: [draft] });
  meta = fake.create({ eligiblePages: [basics.pagePlatformId], ...metaOpts });
  return { ws, draft, basics };
};
const approve = (c) => b.approveDraft(c.ws.org, c.ws.owner.id, c.draft);
const status = async (c) => (await h.models.CampaignDraft.findByPk(c.draft)).status;
const nothingCreated = () => assert.deepEqual(meta.counts(), { campaigns: 0, adsets: 0, adcreatives: 0, ads: 0 });
const adsetEvents = () => meta.state.posts.filter((p) => p.kind === 'adsets').map((p) => JSON.parse(p.params.promoted_object).custom_event_type);

describe('when Meta answers the last-fired question with error 100', () => {
  test('the Pixel\'s own event counts are used instead, and a firing event is approved', async () => {
    const c = await conversionDraft({ metaOpts: { lastFiredEdgeFails: true, firedEvents: ['SCHEDULE'] } });
    await approve(c);
    assert.deepEqual(adsetEvents(), ['SCHEDULE', 'SCHEDULE']);
    assert.ok(meta.state.gets.some((g) => g.url.endsWith('/stats') && g.params.aggregation === 'event'));
  });
  test('an event the counts do not show is still blocked, before Meta is touched', async () => {
    const c = await conversionDraft({ metaOpts: { lastFiredEdgeFails: true, firedEvents: ['PURCHASE'] } });
    await assert.rejects(() => approve(c), (e) => e.statusCode === 400 && /not been seen firing/.test(e.message));
    nothingCreated();
  });
  test('if both ways fail, approval is blocked and the message gives both answers', async () => {
    const c = await conversionDraft({ metaOpts: { lastFiredEdgeFails: true } });
    meta.state.eventStatsFail = true;
    await assert.rejects(() => approve(c), (e) => e.statusCode === 503 && /last-fired lookup said HTTP 400, error code 100/.test(e.message));
    nothingCreated();
  });
});

describe('conversion tracking is a hard prerequisite for Leads and Sales', () => {
  test('Leads: a verified event is used on every ad set', async () => {
    const c = await conversionDraft();
    await approve(c);
    assert.deepEqual(adsetEvents(), ['SCHEDULE', 'SCHEDULE']);
    assert.equal(await status(c), 'created');
  });
  test('Leads: if Meta cannot be asked, approval is blocked and NOTHING is written to Meta', async () => {
    const c = await conversionDraft({ metaOpts: { eventCheckFails: true } });
    await assert.rejects(() => approve(c), (e) => e.statusCode === 503 && /Could not verify the conversion event/.test(e.message));
    nothingCreated();
    assert.notEqual(await status(c), 'created');
  });
  test('Leads: once Meta answers again the same draft can be approved', async () => {
    const c = await conversionDraft({ metaOpts: { eventCheckFails: true } });
    await assert.rejects(() => approve(c));
    meta.state.eventCheckFails = false;
    await approve(c);
    assert.equal(await status(c), 'created');
  });
  test('Leads: a recommended event that never fired falls back to LEAD when LEAD has fired', async () => {
    const c = await conversionDraft({ metaOpts: { firedEvents: ['LEAD'] } });
    await approve(c);
    assert.deepEqual(adsetEvents(), ['LEAD', 'LEAD']);
  });
  test('Leads: if neither the recommended event nor LEAD has ever fired, approval is blocked before Meta is touched', async () => {
    const c = await conversionDraft({ metaOpts: { firedEvents: [] } });
    await assert.rejects(() => approve(c), (e) => e.statusCode === 400 && /not been seen firing/.test(e.message));
    nothingCreated();
  });
  test('Sales: PURCHASE must be proven; an unverifiable or silent Pixel blocks approval', async () => {
    const down = await conversionDraft({ objective: 'OUTCOME_SALES', metaOpts: { eventCheckFails: true } });
    await assert.rejects(() => approve(down), (e) => e.statusCode === 503);
    nothingCreated(); meta.restore();
    const silent = await conversionDraft({ objective: 'OUTCOME_SALES', metaOpts: { firedEvents: ['LEAD'] } });
    await assert.rejects(() => approve(silent), (e) => e.statusCode === 400 && /PURCHASE/.test(e.message));
    nothingCreated(); meta.restore();
    const ok = await conversionDraft({ objective: 'OUTCOME_SALES', metaOpts: { firedEvents: ['PURCHASE'] } });
    await approve(ok);
    assert.deepEqual(adsetEvents(), ['PURCHASE', 'PURCHASE']);
  });
  test('Traffic never needs a conversion event, so an event outage does not block it', async () => {
    const ws = await h.makeWorkspace(); const basics = await h.makeMetaBasics(ws.org, ws.owner.id);
    const draft = await h.makeMetaDraft({ org: ws.org, owner: ws.owner, basics });
    meta = fake.create({ eligiblePages: [basics.pagePlatformId], eventCheckFails: true });
    await b.approveDraft(ws.org, ws.owner.id, draft);
    assert.equal(meta.state.gets.filter((g) => /event_last_fired_time/.test(g.url)).length, 0);
    assert.equal(meta.count('campaigns'), 1);
  });
});

// ------------------------------------------------------------------ generation
const trafficAnswer = (creativeId) => JSON.stringify({
  name: 'Traffic', objective: 'OUTCOME_TRAFFIC', budgetStrategy: 'ABO', confidence: 'high',
  adSets: [{ name: 'Cold', allocationPercent: 100, targeting: { geo_locations: { countries: ['IN'] }, age_min: 25, age_max: 45 }, placement: 'AUTOMATIC',
    ads: [{ name: 'A1', headline: 'H', primaryText: 'P', description: 'D', ctaType: 'LEARN_MORE', creativeSourceType: 'creative', creativeSourceId: creativeId, hookType: 'question', angle: 'benefit_led', offer: 'none' }] }],
});
const generate = async ({ pixel = true, website = 'https://shop.test', goal = 'Bring qualified visitors to the pricing page', metaOpts = {}, extra = {} } = {}) => {
  const ws = await h.makeWorkspace(); const basics = await h.makeMetaBasics(ws.org, ws.owner.id);
  if (pixel) await h.sequelize.query('UPDATE meta_ad_accounts SET primary_pixel_id = ? WHERE id = ?', { replacements: [`px${h.unique()}`, basics.acct] });
  await h.sequelize.query('UPDATE organizations SET website = ? WHERE id = ?', { replacements: [website, ws.org] });
  meta = fake.create({ eligiblePages: [basics.pagePlatformId], ...metaOpts });
  ai.generateText = async ({ system }) => (/building a concrete/i.test(system || '') ? trafficAnswer(basics.creative) : '[]');
  const draft = await b.generateDraft(ws.org, ws.owner.id, { adAccountId: basics.acct, pageId: basics.page, goalDescription: goal, budgetType: 'DAILY', budgetAmount: 30000, specialAdCategory: 'NONE', endDate: new Date(Date.now() + 10 * 86400000).toISOString(), adsPerAdSet: 1, ...extra });
  const sets = await h.models.CampaignDraftAdSet.findAll({ where: { campaignDraftId: draft.id } });
  return { draft, sets, ws };
};

describe('smarter objective strategy at generation', () => {
  test('a traffic goal with a Pixel that records page views optimises for landing page views', async () => {
    const { sets } = await generate();
    assert.deepEqual(sets.map((s) => s.optimizationGoal), ['LANDING_PAGE_VIEWS']);
  });
  test('without a Pixel it stays on link clicks', async () => {
    assert.deepEqual((await generate({ pixel: false })).sets.map((s) => s.optimizationGoal), ['LINK_CLICKS']);
  });
  test('if the Pixel has never recorded a page view, or cannot be checked, it stays on link clicks', async () => {
    assert.deepEqual((await generate({ metaOpts: { firedEvents: [] } })).sets.map((s) => s.optimizationGoal), ['LINK_CLICKS']);
    assert.deepEqual((await generate({ metaOpts: { eventCheckFails: true } })).sets.map((s) => s.optimizationGoal), ['LINK_CLICKS']);
  });
  test('a volume-oriented goal stays on link clicks', async () => {
    assert.deepEqual((await generate({ goal: 'Maximize clicks for the sale' })).sets.map((s) => s.optimizationGoal), ['LINK_CLICKS']);
  });
  test('the reason is kept in the decision record', async () => {
    const { draft } = await generate();
    const rec = await h.models.AiDecisionRecord.findOne({ where: { platform: 'meta', subjectId: draft.id } });
    const record = typeof rec.record === 'string' ? JSON.parse(rec.record) : rec.record;
    assert.equal(record.objective.optimization.goal, 'LANDING_PAGE_VIEWS');
    assert.match(record.objective.optimization.reason, /landing page views/i);
  });
});

describe('generating a draft has no external side effects', () => {
  test('no audience, campaign or ad set is created on Meta unless retargeting or lookalikes were asked for', async () => {
    await generate();
    assert.deepEqual(meta.counts(), { campaigns: 0, adsets: 0, adcreatives: 0, ads: 0 });
    const writes = meta.state.posts.map((p) => p.url);
    assert.deepEqual(writes, [], `unexpected writes to Meta: ${writes.join(', ')}`);
  });
});
