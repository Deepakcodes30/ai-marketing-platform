// Phase 5: a campaign draft is bound to one current business context, goal, account, budget and plan; the Google budget split is exact; approval is gated by a scorecard.
const h = require('../helpers/db');
const fake = require('../helpers/fakeMeta');
const { start } = require('../helpers/http');
const { test, describe, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const ai = require('../../src/services/ai');
const b = require('../../src/services/campaignBuilder.service');
const google = require('../../src/services/googleCampaignPlanner.service');
const brainVersions = require('../../src/services/businessBrainVersion.service');
const { CampaignPlan, CampaignDraft, CreativeAssetProfile, MetaAdAccount, GoogleCampaignPlan } = h.models;

let srv; let meta;
before(async () => { srv = await start(); });
after(async () => { await srv.close(); await h.sequelize.close(); });
const real = { gen: ai.generateText };
afterEach(() => { ai.generateText = real.gen; if (meta) meta.restore(); meta = null; });

const GOAL = 'Sell more backpacks';
const answer = (pick, extra = {}, why = 'o') => JSON.stringify({
  name: 'Sale', objective: 'OUTCOME_TRAFFIC', budgetStrategy: 'ABO',
  decisionReasoning: { objectiveWhy: why, audienceWhy: 'a', creativeWhy: 'c', budgetWhy: 'b', risks: [] },
  adSets: [{ name: 'Cold', allocationPercent: 100, targeting: { geo_locations: { countries: ['IN'] }, age_min: 25, age_max: 45 }, placement: 'AUTOMATIC',
    ads: [{ name: 'A1', headline: 'Rain-proof your commute', primaryText: 'A bag that keeps your laptop dry.', description: 'D', ctaType: 'LEARN_MORE', creativeSourceType: 'creative', creativeSourceId: pick, hookType: 'question', angle: 'benefit', offer: 'none' }] }],
  ...extra,
});
const setup = async () => {
  const ws = await h.makeWorkspace();
  const basics = await h.makeMetaBasics(ws.org, ws.owner.id);
  meta = fake.create({ eligiblePages: [basics.pagePlatformId] });
  await CreativeAssetProfile.destroy({ where: { organizationId: ws.org } });
  return { ws, basics };
};
const build = (ws, basics, over = {}) => b.generateDraft(ws.org, ws.owner.id, {
  adAccountId: basics.acct, pageId: basics.page, goalDescription: GOAL, budgetType: 'DAILY', budgetAmount: 30000, specialAdCategory: 'NONE',
  endDate: new Date(Date.now() + 10 * 86400000).toISOString(), adsPerAdSet: 1, ...over,
});
// A saved plan written against exactly what the build will use now (so it is current), unless `over` says otherwise.
const makePlan = async (ws, basics, over = {}) => {
  const stamp = await brainVersions.stampFor(ws.org, 'meta');
  return CampaignPlan.create({
    organizationId: ws.org, adAccountId: basics.acct, createdByUserId: ws.owner.id, goalDescription: GOAL, budgetAmount: 30000, budgetType: 'DAILY', budgetCurrency: 'INR',
    recommendedObjective: 'OUTCOME_TRAFFIC', campaignStructure: 'one ad set', audienceRecommendations: [], creativeStrategy: 'show the bag in rain',
    businessBrainVersion: stamp.businessBrainVersion, strategyVersion: stamp.strategyVersion, ...over,
  });
};
const builderAi = (pickId, extra, why) => { const seen = []; ai.generateText = async ({ system, prompt }) => { if (/building a concrete/i.test(system || '')) { seen.push(prompt); return answer(pickId, extra, why); } return '[]'; }; return seen; };

describe('the plan must still be true for the campaign being built', () => {
  test('an unknown plan is a 404, not silently ignored', async () => {
    const { ws, basics } = await setup();
    builderAi(basics.creative);
    await assert.rejects(() => build(ws, basics, { campaignPlanId: 999999 }), (e) => e.statusCode === 404 && /plan was not found/i.test(e.message));
  });

  test('a plan that matches is used, stamped current, and its objective recorded as kept', async () => {
    const { ws, basics } = await setup();
    const plan = await makePlan(ws, basics);
    const seen = builderAi(basics.creative);
    const draft = await build(ws, basics, { campaignPlanId: plan.id });
    assert.equal(draft.planFreshness.status, 'current');
    assert.equal(draft.planFreshness.reusedAsHistory, false);
    assert.equal(draft.planAdherence.objective.kept, true);
    assert.equal(draft.goalDescription, GOAL);
    assert.match(seen[0], /The agreed strategic plan/);
    assert.match(seen[0], /"objective" MUST be OUTCOME_TRAFFIC/);
  });

  test('a different budget, goal, account currency or Business Brain stops the build with the changes listed, before anything is generated', async () => {
    const { ws, basics } = await setup();
    const plan = await makePlan(ws, basics);
    let called = 0; ai.generateText = async () => { called += 1; return '[]'; };
    await assert.rejects(() => build(ws, basics, { campaignPlanId: plan.id, budgetAmount: 50000, goalDescription: 'Get brand awareness' }), (e) => {
      assert.equal(e.statusCode, 409); assert.equal(e.code, 'PLAN_OUT_OF_DATE');
      const fields = e.details.changes.map((c) => c.field).sort();
      assert.deepEqual(fields, ['budgetAmount', 'goal']);
      assert.deepEqual(e.details.options, ['replan', 'reuse_as_background']);
      assert.equal(e.details.planId, plan.id);
      return true;
    });
    assert.equal(called, 0, 'no AI call was paid for');
    assert.equal(await CampaignDraft.count({ where: { organizationId: ws.org } }), 0);
    // the Business Brain moved on after the plan was written (a plan stamped with another version)
    const old = await makePlan(ws, basics, { businessBrainVersion: 999 });
    await assert.rejects(() => build(ws, basics, { campaignPlanId: old.id }), (e) => e.code === 'PLAN_OUT_OF_DATE' && e.details.changes.some((c) => c.field === 'businessBrain'));
  });

  test('a plan with no recorded versions is "unverified": the build goes ahead and says so', async () => {
    const { ws, basics } = await setup();
    const plan = await makePlan(ws, basics, { businessBrainVersion: null, strategyVersion: null });
    builderAi(basics.creative);
    const draft = await build(ws, basics, { campaignPlanId: plan.id });
    assert.equal(draft.planFreshness.status, 'unverified');
  });

  test('reusing an out-of-date plan as background: the AI is told it is outdated, its objective is not enforced, and the draft records that', async () => {
    const { ws, basics } = await setup();
    const plan = await makePlan(ws, basics, { recommendedObjective: 'OUTCOME_AWARENESS' });
    const seen = builderAi(basics.creative);
    const draft = await build(ws, basics, { campaignPlanId: plan.id, budgetAmount: 45000, reuseOutdatedPlan: true });
    assert.match(seen[0], /OUTDATED/);
    assert.doesNotMatch(seen[0], /"objective" MUST be/);
    assert.equal(draft.objective, 'OUTCOME_TRAFFIC', 'the AI choice stands; the old plan did not override it');
    assert.equal(draft.planFreshness.status, 'changed');
    assert.equal(draft.planFreshness.reusedAsHistory, true);
    assert.deepEqual(draft.planAdherence, { planId: plan.id, asHistory: true });
  });
});

describe('the plan objective is kept through the builder', () => {
  test('an AI that proposes a different objective is overridden, and the record shows it', async () => {
    const { ws, basics } = await setup();
    await MetaAdAccount.update({ primaryPixelId: 'px_1' }, { where: { id: basics.acct } });
    const plan = await makePlan(ws, basics, { recommendedObjective: 'OUTCOME_SALES' });
    builderAi(basics.creative, {}, 'Deviation: I prefer traffic');   // the account CAN run Sales, so this explanation does not count
    const draft = await build(ws, basics, { campaignPlanId: plan.id });
    assert.equal(draft.objective, 'OUTCOME_SALES');
    assert.deepEqual({ planned: draft.planAdherence.objective.planned, proposed: draft.planAdherence.objective.proposedByAi, final: draft.planAdherence.objective.final, kept: draft.planAdherence.objective.kept },
      { planned: 'OUTCOME_SALES', proposed: 'OUTCOME_TRAFFIC', final: 'OUTCOME_SALES', kept: true });
  });

  test('with no Pixel on the account, an explained "Deviation:" is allowed - and recorded with the reason; an unexplained one is not', async () => {
    const { ws, basics } = await setup();
    const plan = await makePlan(ws, basics, { recommendedObjective: 'OUTCOME_SALES' });
    builderAi(basics.creative, {}, 'Deviation: this account has no Pixel');
    const ok = await build(ws, basics, { campaignPlanId: plan.id });
    assert.equal(ok.objective, 'OUTCOME_TRAFFIC');
    assert.equal(ok.planAdherence.objective.kept, false);
    assert.match(ok.planAdherence.objective.reason, /no Pixel/i);
    builderAi(basics.creative, {}, 'because I felt like it');
    const forced = await build(ws, basics, { campaignPlanId: plan.id });
    assert.equal(forced.objective, 'OUTCOME_SALES');
  });
});

describe('the Google plan keeps an exact budget split', () => {
  const makeAcct = async () => {
    const ws = await h.makeWorkspace();
    const { encrypt } = require('../../src/utils/tokenEncryption.util');
    const acct = await h.row('google_ad_accounts', { organization_id: ws.org, connected_by_user_id: ws.owner.id, status: 'connected', google_customer_id: '1234567890', refresh_token: encrypt('r'), currency_code: 'INR' });
    return { ws, acct };
  };
  const plan = (budgetAllocation) => JSON.stringify({ recommendedChannelType: 'SEARCH', adGroupStructure: 'two', budgetAllocation, keywordGroups: [], adCopyStrategy: 'x', testingStrategy: 'y', reasoning: 'z' });
  const run = async (budgetAllocation, budget = 100) => {
    const { ws, acct } = await makeAcct();
    ai.generateText = async () => plan(budgetAllocation);
    return google.generatePlan(ws.org, ws.owner.id, { adAccountId: acct, goalDescription: 'Sell backpacks', budgetAmount: budget, budgetCurrency: 'INR' });
  };
  test('shares become percentages and money that add up exactly to the budget', async () => {
    const p = await run([{ label: 'Brand keywords', percentage: 33.333 }, { label: 'Non-brand keywords', percentage: 33.333 }, { label: 'Retargeting', percentage: 33.334 }]);
    const lines = p.budgetAllocation.split('\n');
    assert.equal(lines.length, 3);
    assert.match(lines[0], /^Brand keywords: 33\.33% \(33\.33 INR per day\)$/);
    assert.match(lines[2], /^Retargeting: 33\.34% \(33\.34 INR per day\)$/);
    const sum = lines.map((l) => Number(/\(([\d.]+) INR/.exec(l)[1])).reduce((a, c) => a + c, 0);
    assert.equal(Math.round(sum * 100), 10000);
  });
  test('bad numbers fall back to an equal split; an old free-text split is not stored as the split', async () => {
    const eq = await run([{ label: 'A', percentage: -5 }, { label: 'B', percentage: 'lots' }]);
    assert.match(eq.budgetAllocation, /A: 50% \(50\.00 INR per day\)\nB: 50% \(50\.00 INR per day\)/);
    const legacy = await run('60% brand, 40% non-brand');
    assert.equal(legacy.budgetAllocation, null);
  });
});

describe('the scorecard gates approval', () => {
  const sales = async () => {
    const { ws, basics } = await setup();
    const plan = await makePlan(ws, basics, { recommendedObjective: 'OUTCOME_SALES' });
    builderAi(basics.creative, {}, 'because');       // overridden to SALES by the plan; the account has no Pixel
    const draft = await build(ws, basics, { campaignPlanId: plan.id });
    return { ws, basics, draft, plan };
  };

  test('the existing Pixel message still comes first; a draft with a scorecard blocker the old checks do not catch is stopped with the reason and the fix, and nothing is created on Meta', async () => {
    const { ws, basics, draft } = await sales();
    await assert.rejects(() => b.approveDraft(ws.org, ws.owner.id, draft.id), (e) => /no primary Pixel chosen/i.test(e.message));
    const { CampaignDraftAdSet } = h.models;
    await MetaAdAccount.update({ primaryPixelId: 'px_1' }, { where: { id: basics.acct } });
    const set = await CampaignDraftAdSet.findOne({ where: { campaignDraftId: draft.id } });
    await set.update({ targeting: { age_min: 25, age_max: 45 } });
    await assert.rejects(() => b.approveDraft(ws.org, ws.owner.id, draft.id), (e) => {
      assert.equal(e.statusCode, 400); assert.equal(e.code, 'CAMPAIGN_REVIEW_BLOCKED');
      assert.ok(e.details.blockers.some((x) => x.area === 'audience' && /location/i.test(x.title)));
      assert.ok(e.details.blockers.every((x) => x.fix));
      return true;
    });
    assert.equal(meta.counts().campaigns, 0);
  });

  test('GET /review shows the verdict, areas and the blocker; nothing is promised about results', async () => {
    const { ws, draft } = await sales();
    const r = await srv.call('GET', `/organizations/${ws.org}/campaign-drafts/${draft.id}/review`, { token: ws.owner.token });
    assert.equal(r.status, 200);
    const card = r.json.data.scorecard;
    assert.equal(card.verdict, 'blocked');
    assert.ok(card.counts.block >= 1);
    assert.match(card.note, /does not predict/i);
    assert.equal(r.json.data.aiReview, null);
    assert.ok(card.areas.some((a) => a.key === 'conversion' && a.level === 'block'));
    const other = await h.makeWorkspace();
    const denied = await srv.call('GET', `/organizations/${other.org}/campaign-drafts/${draft.id}/review`, { token: other.owner.token });
    assert.equal(denied.status, 404);
    assert.equal((await srv.call('GET', `/organizations/${ws.org}/campaign-drafts/${draft.id}/review`, {})).status, 401);
  });

  test('a campaign with no blockers approves (warnings do not stop it)', async () => {
    const { ws, basics } = await setup();
    builderAi(basics.creative);
    const draft = await build(ws, basics);
    const r = await srv.call('GET', `/organizations/${ws.org}/campaign-drafts/${draft.id}/review`, { token: ws.owner.token });
    assert.equal(r.json.data.scorecard.counts.block, 0, JSON.stringify(r.json.data.scorecard.items.filter((i) => i.level === 'block')));
    const done = await b.approveDraft(ws.org, ws.owner.id, draft.id);
    assert.equal(done.status, 'created');
    assert.equal(meta.counts().campaigns, 1);
  });
});

describe('the optional AI review', () => {
  const drafted = async () => { const { ws, basics } = await setup(); builderAi(basics.creative); const draft = await build(ws, basics); return { ws, draft }; };
  const review = (areas, recommendations = []) => JSON.stringify({ areas, recommendations });

  test('stores a review; any note or recommendation that forecasts results is replaced or dropped', async () => {
    const { ws, draft } = await drafted();
    ai.generateText = async () => review([
      { area: 'business_fit', verdict: 'good', note: 'It sells what the business sells.' },
      { area: 'audience_logic', verdict: 'good', note: 'This will deliver 3x ROAS for you.' },
      { area: 'creative_message_fit', verdict: 'concern', note: 'The headline does not name the product.' },
    ], ['Name the backpack in the headline.', 'You will generate 200 leads if you do this.']);
    const r = await srv.call('POST', `/organizations/${ws.org}/campaign-drafts/${draft.id}/ai-review`, { token: ws.owner.token });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const rv = r.json.data.aiReview;
    assert.equal(rv.areas.length, 3);
    assert.equal(rv.areas.find((a) => a.area === 'business_fit').verdict, 'good');
    const bad = rv.areas.find((a) => a.area === 'audience_logic');
    assert.equal(bad.verdict, 'concern'); assert.doesNotMatch(bad.note, /ROAS/);
    assert.deepEqual(rv.recommendations, ['Name the backpack in the headline.']);
    const again = await srv.call('GET', `/organizations/${ws.org}/campaign-drafts/${draft.id}/review`, { token: ws.owner.token });
    assert.equal(again.json.data.aiReview.areas.length, 3);
  });

  test('a provider failure is a clean 502; an approved draft cannot be reviewed', async () => {
    const { ws, draft } = await drafted();
    ai.generateText = async () => { throw new Error('boom'); };
    const r = await srv.call('POST', `/organizations/${ws.org}/campaign-drafts/${draft.id}/ai-review`, { token: ws.owner.token });
    assert.equal(r.status, 502);
    ai.generateText = real.gen;
    await b.approveDraft(ws.org, ws.owner.id, draft.id);
    const closed = await srv.call('POST', `/organizations/${ws.org}/campaign-drafts/${draft.id}/ai-review`, { token: ws.owner.token });
    assert.equal(closed.status, 400);
  });

  test('the Google review route 404s for a draft that does not exist', async () => {
    const ws = await h.makeWorkspace();
    const r = await srv.call('GET', `/organizations/${ws.org}/google-campaign-drafts/999999/review`, { token: ws.owner.token });
    assert.equal(r.status, 404);
    const p = await srv.call('POST', `/organizations/${ws.org}/google-campaign-drafts/999999/ai-review`, { token: ws.owner.token });
    assert.equal(p.status, 404);
  });
});
