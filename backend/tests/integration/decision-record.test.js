const h = require('../helpers/db');
const fake = require('../helpers/fakeMeta');
const { start } = require('../helpers/http');
const { test, describe, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const b = require('../../src/services/campaignBuilder.service');
const ai = require('../../src/services/ai');
const versions = require('../../src/services/businessBrainVersion.service');
const buildContext = require('../../src/services/businessBrain.service');

let meta; let srv;
before(async () => { srv = await start(); });
afterEach(() => { if (meta) meta.restore(); meta = null; });
after(async () => { await srv.close(); await h.sequelize.close(); });
const realGenerate = ai.generateText;
afterEach(() => { ai.generateText = realGenerate; });

const reasoning = { objectiveWhy: 'Traffic suits a first campaign.', audienceWhy: 'Two audiences to compare.', creativeWhy: 'Benefit-led copy.', budgetWhy: 'The cold audience needs more.', risks: ['Festival demand may fade quickly.'] };
const answer = (creativeId, withReasoning = true) => JSON.stringify({
  name: 'Diwali sale', objective: 'OUTCOME_TRAFFIC', budgetStrategy: 'ABO', confidence: 'very high',
  ...(withReasoning ? { decisionReasoning: reasoning } : {}),
  adSets: [
    { name: 'Cold', allocationPercent: 60, targeting: { geo_locations: { countries: ['IN'] }, age_min: 25, age_max: 45 }, placement: 'AUTOMATIC',
      ads: [{ name: 'A1', headline: 'H', primaryText: 'P', description: 'D', ctaType: 'LEARN_MORE', creativeSourceType: 'creative', creativeSourceId: creativeId, hookType: 'question', angle: 'benefit_led', offer: 'none' }] },
    { name: 'Warm', allocationPercent: 40, targeting: { geo_locations: { countries: ['IN'] } }, placement: 'AUTOMATIC',
      ads: [{ name: 'A2', headline: 'H2', primaryText: 'P2', description: 'D2', ctaType: 'LEARN_MORE', creativeSourceType: 'creative', creativeSourceId: creativeId, hookType: 'question', angle: 'benefit_led', offer: 'none' }] },
  ],
});

const setup = async () => {
  const ws = await h.makeWorkspace();
  const basics = await h.makeMetaBasics(ws.org, ws.owner.id);
  return { ws, basics };
};
const gen = async ({ ws, basics }, { withReasoning = true } = {}) => {
  if (meta) meta.restore();
  meta = fake.create({ eligiblePages: [basics.pagePlatformId] });
  ai.generateText = async ({ system }) => (/building a concrete/i.test(system || '') ? answer(basics.creative, withReasoning) : '[]');
  const end = new Date(Date.now() + 10 * 86400000).toISOString();
  return b.generateDraft(ws.org, ws.owner.id, { adAccountId: basics.acct, pageId: basics.page, goalDescription: 'Sell more diyas', budgetType: 'DAILY', budgetAmount: 30000, specialAdCategory: 'NONE', endDate: end, adsPerAdSet: 1 });
};
const record = (ctx, draftId) => srv.call('GET', `/organizations/${ctx.ws.org}/campaign-drafts/${draftId}/decision-record`, { token: ctx.ws.owner.token });

describe('every campaign records which Business Brain, Creative DNA and strategy it used', () => {
  test('the first campaign is stamped Business Brain v1, and the exact text the AI read is saved', async () => {
    const ctx = await setup();
    const d = await gen(ctx);
    const row = await h.models.CampaignDraft.findByPk(d.id);
    assert.equal(row.businessBrainVersion, 1);
    const saved = await h.models.BusinessBrainVersion.findAll({ where: { organizationId: ctx.ws.org } });
    assert.equal(saved.length, 1);
    assert.match(saved[0].contextText, /Business:/);
  });

  test('an unchanged Brain does not make a new version; a change does, and old versions keep their old text', async () => {
    const ctx = await setup();
    const a = await gen(ctx);
    const c = await gen(ctx);
    assert.equal((await h.models.CampaignDraft.findByPk(c.id)).businessBrainVersion, 1);
    await h.models.Organization.update({ description: 'Now also selling rangoli kits' }, { where: { id: ctx.ws.org } });
    const e = await gen(ctx);
    assert.equal((await h.models.CampaignDraft.findByPk(e.id)).businessBrainVersion, 2);
    assert.equal((await h.models.CampaignDraft.findByPk(a.id)).businessBrainVersion, 1);
    const v1 = await h.models.BusinessBrainVersion.findOne({ where: { organizationId: ctx.ws.org, version: 1 } });
    const v2 = await h.models.BusinessBrainVersion.findOne({ where: { organizationId: ctx.ws.org, version: 2 } });
    assert.ok(!/rangoli/.test(v1.contextText));
    assert.match(v2.contextText, /rangoli/);
  });

  test('two requests saving the same new Brain at once end up with one version, not two', async () => {
    const ctx = await setup();
    const context = await buildContext.buildContext(ctx.ws.org);
    const text = buildContext.formatContextAsText(context);
    const rows = await Promise.all([1, 2, 3, 4].map(() => versions.recordBrainVersion(ctx.ws.org, context, text)));
    assert.equal(new Set(rows.map((r) => r.version)).size, 1);
    assert.equal(await h.models.BusinessBrainVersion.count({ where: { organizationId: ctx.ws.org } }), 1);
  });

  test('Creative DNA and strategy versions are their position among the business\'s own reports', async () => {
    const ctx = await setup();
    for (const hook of ['question', 'stat']) await h.row('creative_dna_reports', { organization_id: ctx.ws.org, winning_hook: hook, ads_analyzed_count: 40, created_by_user_id: ctx.ws.owner.id });
    await h.row('marketing_strategies', { organization_id: ctx.ws.org, goal: 'Grow sales', strategy: JSON.stringify({ positioning: 'Premium diyas' }) });
    const d = await gen(ctx);
    const row = await h.models.CampaignDraft.findByPk(d.id);
    assert.equal(row.creativeDnaVersion, 2);
    assert.equal(row.strategyVersion, 1);
    const r = await record(ctx, d.id);
    const labels = r.json.data.decisionRecord.dataUsed.map((x) => x.label);
    assert.ok(labels.includes('Creative DNA v2'), labels.join(' | '));
    assert.ok(labels.includes('Marketing strategy v1'));
  });

  test('a Creative DNA report with no winner is not claimed as used', async () => {
    const ctx = await setup();
    await h.row('creative_dna_reports', { organization_id: ctx.ws.org, ads_analyzed_count: 5, created_by_user_id: ctx.ws.owner.id });
    const d = await gen(ctx);
    assert.equal((await h.models.CampaignDraft.findByPk(d.id)).creativeDnaVersion, null);
  });
});

describe('the AI Decision Record', () => {
  test('holds goal, objective, audience, creative and budget with reasons, data used, confidence and risks', async () => {
    const ctx = await setup();
    const d = await gen(ctx);
    const r = await record(ctx, d.id);
    assert.equal(r.status, 200, r.text);
    const rec = r.json.data.decisionRecord;
    assert.equal(rec.goal.text, 'Sell more diyas');
    assert.equal(rec.objective.value, 'OUTCOME_TRAFFIC');
    assert.equal(rec.objective.why, reasoning.objectiveWhy);
    assert.equal(rec.audience.why, reasoning.audienceWhy);
    assert.equal(rec.creative.why, reasoning.creativeWhy);
    assert.equal(rec.budget.why, reasoning.budgetWhy);
    assert.equal(rec.budget.type, 'DAILY');
    assert.deepEqual(rec.budget.shares.map((s) => [s.adSet, s.percent, s.amount]), [['Cold', 60, 18000], ['Warm', 40, 12000]]);
    assert.ok(rec.dataUsed.some((x) => x.label === 'Business Brain v1'));
    assert.ok(['high', 'medium', 'low'].includes(rec.confidence.level));
    assert.ok(rec.risks.some((x) => x.source === 'ai' && /Festival/.test(x.text)));
    assert.equal(rec.versions.businessBrain, 1);
  });

  test('confidence is computed: the AI claiming "very high" changes nothing, and a bare account is not high', async () => {
    const ctx = await setup();
    const d = await gen(ctx);
    const rec = (await record(ctx, d.id)).json.data.decisionRecord;
    assert.notEqual(rec.confidence.level, 'high');
    assert.ok(rec.confidence.factors.length >= 4);
    assert.match(rec.confidence.basis, /not stated by the AI/);
  });

  test('when the AI gives no reasons the campaign is still created and the gaps are shown, not invented', async () => {
    const ctx = await setup();
    const d = await gen(ctx, { withReasoning: false });
    const rec = (await record(ctx, d.id)).json.data.decisionRecord;
    assert.equal(rec.objective.why, null);
    assert.equal(rec.creative.why, null);
    assert.ok(rec.confidence.factors.find((f) => f.key === 'explained').points === 0);
  });

  test('if the record cannot be saved, the campaign is not lost', async () => {
    const ctx = await setup();
    const original = h.models.AiDecisionRecord.create;
    h.models.AiDecisionRecord.create = async () => { throw new Error('disk full'); };
    try {
      const d = await gen(ctx);
      assert.ok(d.id);
      assert.equal((await record(ctx, d.id)).status, 404);
    } finally { h.models.AiDecisionRecord.create = original; }
  });

  test('edits after generation are listed as changes since the AI proposed it; the record itself is untouched', async () => {
    const ctx = await setup();
    const d = await gen(ctx);
    const first = (await h.models.CampaignDraftAdSet.findAll({ where: { campaignDraftId: d.id }, order: [['id', 'ASC']] }))[0];
    const edit = await srv.call('PATCH', `/organizations/${ctx.ws.org}/campaign-drafts/ad-sets/${first.id}`, { token: ctx.ws.owner.token, body: { allocationPercent: 80 } });
    assert.equal(edit.status, 200, edit.text);
    const rec = (await record(ctx, d.id)).json.data.decisionRecord;
    assert.ok(rec.editedSinceProposal.some((c) => /60% to 80%/.test(c)), JSON.stringify(rec.editedSinceProposal));
    assert.deepEqual(rec.budget.shares.map((s) => s.percent), [60, 40], 'the record still shows what the AI proposed');
  });

  test('a draft without a record (made before this feature) says so instead of inventing one', async () => {
    const ctx = await setup();
    const basics = ctx.basics;
    const draft = await h.makeMetaDraft({ org: ctx.ws.org, owner: ctx.ws.owner, basics });
    const r = await record(ctx, draft);
    assert.equal(r.status, 404);
    assert.match(r.text, /before records were introduced/);
  });

  test('a stranger from another workspace cannot read the record', async () => {
    const ctx = await setup();
    const other = await h.makeWorkspace();
    const d = await gen(ctx);
    const r = await srv.call('GET', `/organizations/${ctx.ws.org}/campaign-drafts/${d.id}/decision-record`, { token: other.owner.token });
    assert.ok([403, 404].includes(r.status), String(r.status));
    assert.ok(!/Sell more diyas/.test(r.text));
  });

  test('a record is looked up inside the caller\'s own workspace only', async () => {
    const ctx = await setup();
    const other = await h.makeWorkspace();
    const d = await gen(ctx);
    const r = await srv.call('GET', `/organizations/${other.org}/campaign-drafts/${d.id}/decision-record`, { token: other.owner.token });
    assert.equal(r.status, 404);
  });
});

describe('Business Brain versions API', () => {
  test('lists versions with how many campaigns were built on each, and flags unsaved changes', async () => {
    const ctx = await setup();
    await gen(ctx); await gen(ctx);
    await h.models.Organization.update({ description: 'Changed once' }, { where: { id: ctx.ws.org } });
    await gen(ctx);
    const r = await srv.call('GET', `/organizations/${ctx.ws.org}/business-brain/versions`, { token: ctx.ws.owner.token });
    assert.equal(r.status, 200, r.text);
    const body = r.json.data;
    assert.deepEqual(body.versions.map((v) => [v.version, v.campaignsBuiltOnIt]), [[2, 1], [1, 2]]);
    assert.equal(body.latestVersion, 2);
    assert.equal(body.hasUnsavedChanges, false);
    await h.models.Organization.update({ description: 'Changed again' }, { where: { id: ctx.ws.org } });
    assert.equal((await srv.call('GET', `/organizations/${ctx.ws.org}/business-brain/versions`, { token: ctx.ws.owner.token })).json.data.hasUnsavedChanges, true);
  });

  test('a version returns its exact text and two versions can be compared', async () => {
    const ctx = await setup();
    await gen(ctx);
    await h.models.Organization.update({ description: 'Brand new description line' }, { where: { id: ctx.ws.org } });
    await gen(ctx);
    const one = await srv.call('GET', `/organizations/${ctx.ws.org}/business-brain/versions/1`, { token: ctx.ws.owner.token });
    assert.equal(one.status, 200);
    assert.match(one.json.data.version.contextText, /Business:/);
    const diff = await srv.call('GET', `/organizations/${ctx.ws.org}/business-brain/versions/compare?from=1&to=2`, { token: ctx.ws.owner.token });
    assert.equal(diff.status, 200, diff.text);
    const added = diff.json.data.comparison.changes.filter((c) => c.type === 'added').map((c) => c.text).join('\n');
    assert.match(added, /Brand new description line/);
  });

  test('unknown versions are 404, junk is refused, and strangers are kept out', async () => {
    const ctx = await setup();
    await gen(ctx);
    assert.equal((await srv.call('GET', `/organizations/${ctx.ws.org}/business-brain/versions/99`, { token: ctx.ws.owner.token })).status, 404);
    assert.equal((await srv.call('GET', `/organizations/${ctx.ws.org}/business-brain/versions/abc`, { token: ctx.ws.owner.token })).status, 404);
    assert.ok([400, 422].includes((await srv.call('GET', `/organizations/${ctx.ws.org}/business-brain/versions/compare?from=1`, { token: ctx.ws.owner.token })).status));
    const other = await h.makeWorkspace();
    for (const p of ['versions', 'versions/1', 'versions/compare?from=1&to=1']) {
      const r = await srv.call('GET', `/organizations/${ctx.ws.org}/business-brain/${p}`, { token: other.owner.token });
      assert.ok([403, 404].includes(r.status), `${p}: ${r.status}`);
    }
  });
});
