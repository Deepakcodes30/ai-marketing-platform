import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const c = await import('../src/utils/createCampaign.js');
const SRC = join(import.meta.dirname, '..', 'src');
const read = (p) => readFileSync(join(SRC, p), 'utf8');

const metaPlan = { id: 4, recommendedObjective: 'OUTCOME_SALES', reasoning: 'Sales fits.', budgetType: 'DAILY', budgetAmount: 500, budgetCurrency: 'INR', creativeStrategy: 'Lead with the leather close-up.', campaignStructure: '1 campaign, 2 ad sets', audienceRecommendations: [{ name: 'Busy parents', description: 'Aged 28-40' }, { name: 'Gift buyers' }] };
const googlePlan = { id: 9, recommendedChannelType: 'SEARCH', budgetAmount: 25, budgetCurrency: 'USD', adCopyStrategy: 'Match the query', adGroupStructure: '2 ad groups', keywordRecommendations: [{ adGroupName: 'Brand', keywords: [{ text: 'leather bag', matchType: 'EXACT' }, { text: 'backpack', matchType: 'PHRASE' }] }] };

describe('step 1: the goal', () => {
  const ok = { platform: 'meta', goal: 'More purchases', budgetType: 'DAILY', budgetAmount: '500', adAccountId: '3' };
  test('what is missing is said in plain words, one thing at a time', () => {
    assert.equal(c.goalError(ok), null);
    assert.match(c.goalError({ ...ok, goal: '  ' }), /achieve/); assert.match(c.goalError({ ...ok, goal: 'abc' }), /achieve/);
    assert.match(c.goalError({ ...ok, adAccountId: '' }), /ad account/); assert.match(c.goalError({ ...ok, budgetType: '' }), /budget type/);
    assert.match(c.goalError({ ...ok, budgetAmount: '0' }), /budget/); assert.match(c.goalError({ ...ok, budgetAmount: 'x' }), /budget/);
  });
  test('Google needs no budget type; Meta never defaults one', () => { assert.equal(c.goalError({ ...ok, platform: 'google', budgetType: '' }), null); });
  test('the plan request carries the person\'s budget decision, and Google gets none', () => {
    assert.deepEqual(c.planPayload({ ...ok, currency: 'inr' }), { goalDescription: 'More purchases', budgetType: 'DAILY', budgetAmount: 500, budgetCurrency: 'INR', adAccountId: 3 });
    assert.ok(!('budgetType' in c.planPayload({ ...ok, platform: 'google', currency: 'USD' })));
  });
  test('only connected accounts are offered', () => { assert.deepEqual(c.connectedAccounts([{ id: 1, status: 'connected' }, { id: 2, status: 'revoked' }, null]).map((a) => a.id), [1]); assert.deepEqual(c.connectedAccounts(null), []); });
});

describe('step 2: "Here\'s what I recommend"', () => {
  test('Meta rows are in the order the person reads them', () => {
    const rows = c.recommendationRows('meta', metaPlan);
    assert.deepEqual(rows.map((r) => r.key), ['objective', 'platform', 'budget', 'audience', 'conversion', 'creative', 'structure']);
    assert.equal(rows[0].value, 'Sales'); assert.equal(rows[4].value, 'Purchases'); assert.match(rows[2].value, /500.* per day/);
    assert.deepEqual(rows[3].lines, ['Busy parents - Aged 28-40', 'Gift buyers']);
  });
  test('a lifetime budget reads "in total"', () => { assert.match(c.recommendationRows('meta', { ...metaPlan, budgetType: 'LIFETIME' }).find((r) => r.key === 'budget').value, /in total/); });
  test('Google shows keywords as the audience and has no invented conversion row', () => {
    const rows = c.recommendationRows('google', googlePlan);
    assert.deepEqual(rows.map((r) => r.key), ['objective', 'platform', 'budget', 'audience', 'creative', 'structure']);
    assert.equal(rows[0].value, 'Search'); assert.deepEqual(rows[3].lines, ['Brand: leather bag, backpack']);
  });
  test('what the plan does not have is left out, never guessed', () => {
    assert.deepEqual(c.recommendationRows('meta', { id: 1, recommendedObjective: 'OUTCOME_TRAFFIC' }).map((r) => r.key), ['objective', 'platform', 'conversion']);
    assert.deepEqual(c.recommendationRows('meta', null), []);
  });
  test('headline', () => { assert.equal(c.recommendationHeadline('meta', metaPlan), "Here's what I recommend: Sales campaign on Meta."); assert.match(c.recommendationHeadline('google', googlePlan), /Search campaign on Google/); });
  test('every objective the planner can return has a label and a conversion goal', () => { for (const k of ['OUTCOME_AWARENESS', 'OUTCOME_TRAFFIC', 'OUTCOME_ENGAGEMENT', 'OUTCOME_LEADS', 'OUTCOME_SALES']) { assert.ok(c.OBJECTIVE_LABELS[k]); assert.ok(c.CONVERSION_GOALS[k]); } });
});

describe('step 3: build', () => {
  test('a single eligible Page is preselected; several or none are a choice', () => { assert.equal(c.defaultPage([{ id: 7 }]), '7'); assert.equal(c.defaultPage([{ id: 7 }, { id: 8 }]), ''); assert.equal(c.defaultPage([]), ''); assert.equal(c.defaultPage(undefined), ''); });
  test('end date and Page are required', () => {
    assert.match(c.buildError({ pageId: '', endDate: c.defaultEndDate() }), /Page/); assert.match(c.buildError({ pageId: '1', endDate: '' }), /end date/);
    assert.match(c.buildError({ pageId: '1', endDate: new Date().toISOString().slice(0, 10) }), /two days/); assert.equal(c.buildError({ pageId: '1', endDate: c.defaultEndDate() }), null);
  });
  test('the builder request carries the plan and the person\'s own choices; optional extras stay off', () => {
    const d = c.draftPayload({ plan: metaPlan, goal: ' More purchases ', budgetType: 'LIFETIME', budgetAmount: '9000', adAccountId: '3', pageId: '7', endDate: '2030-01-01', specialAdCategory: '' });
    assert.equal(d.campaignPlanId, 4); assert.equal(d.adAccountId, 3); assert.equal(d.pageId, 7); assert.equal(d.budgetType, 'LIFETIME'); assert.equal(d.budgetAmount, 9000); assert.equal(d.specialAdCategory, 'NONE'); assert.equal(d.goalDescription, 'More purchases');
    assert.equal(d.includeRetargeting, false); assert.equal(d.includeLookalike, false); assert.equal(d.generateFreshCreatives, false); assert.equal(d.adsPerAdSet, 1); assert.match(d.endDate, /^2030-01-01T/);
  });
  test('only real Meta categories are offered, "none" first', () => { assert.equal(c.SPECIAL_CATEGORIES[0][0], 'NONE'); assert.equal(c.SPECIAL_CATEGORIES.length, 7); });
  test('Google hands the plan to the existing form and the form reads it back safely', () => {
    const href = c.googleBuildHref({ plan: googlePlan, goal: 'Leads', budgetAmount: '25', adAccountId: '2' });
    assert.match(href, /^\/ads\/campaigns\?view=drafts&platform=google&plan=9&account=2&budget=25&goal=Leads$/);
    const q = Object.fromEntries(new URL(href, 'http://x').searchParams);
    assert.deepEqual(c.prefillFromQuery(q), { planId: '9', adAccountId: '2', budgetAmount: '25', goal: 'Leads' });
    assert.deepEqual(c.prefillFromQuery({ plan: 'abc', account: '-1', budget: '-5', goal: ['a'] }), { planId: '', adAccountId: '', budgetAmount: '', goal: 'a' }); assert.deepEqual(c.prefillFromQuery(), { planId: '', adAccountId: '', budgetAmount: '', goal: '' });
  });
});

describe('step 4: review', () => {
  const draft = { id: 11, name: 'Backpacks', status: 'draft', budgetType: 'DAILY', budgetAmount: 500, currency: 'INR', adAccount: { name: 'Main' }, page: { accountName: 'My Page' }, adSets: [{ ads: [{ id: 1 }] }, { ads: [{ id: 2 }, { id: 3 }] }] };
  test('summary counts what approval will create', () => {
    const s = c.draftSummary(draft); assert.equal(s.adSets, 2); assert.equal(s.ads, 3); assert.equal(s.objects, 6); assert.equal(s.editable, true); assert.match(s.budget, /per day/); assert.equal(s.page, 'My Page');
  });
  test('statuses', () => { assert.equal(c.draftSummary({ ...draft, status: 'created' }).created, true); assert.equal(c.draftSummary({ ...draft, status: 'failed', errorMessage: 'Meta said no' }).error, 'Meta said no'); assert.equal(c.draftSummary(null), null); assert.equal(c.draftSummary({ id: 2, status: 'draft' }).adSets, 0); });
  test('steps', () => { assert.deepEqual(c.STEPS.map((s) => s.key), ['goal', 'recommend', 'review', 'done']); assert.equal(c.stepIndex('review'), 2); assert.equal(c.stepIndex('nope'), 0); });
});

describe('the page', () => {
  const page = read('pages/ads/create.js');
  test('it uses the existing planner and builder endpoints, with no new API client', () => {
    for (const h of ['useGenerateCampaignPlanMutation', 'useGenerateGoogleCampaignPlanMutation', 'useGenerateCampaignDraftMutation', 'useApproveCampaignDraftMutation', 'useRejectCampaignDraftMutation', 'useGetEligiblePagesQuery']) assert.ok(page.includes(h), h);
  });
  test('the user never sees the words Planner or Builder', () => { const visible = page.replace(/\/\/.*$/gm, '').replace(/import .*$/gm, ''); assert.ok(!/AI Campaign (Planner|Builder)/.test(visible)); assert.ok(!/>[^<{]*\b(Planner|Builder)\b/.test(visible)); });
  test('approving the campaign asks for a confirmation first, and says it is created paused', () => { assert.match(page, /setConfirming\(true\)/); assert.match(page, /paused/); assert.match(page, /Yes, create it/); });
  test('the page is guarded and stays in the shell', () => { assert.match(read('components/ads/AdsPage.js'), /useAuthGuard/); assert.match(page, /AdsPage/); });
  test('the builder only gained a one-time prefill; planner page and API clients are unchanged', () => {
    const b = read('components/ads/panels/CampaignBuilderPanel.js'); assert.match(b, /prefillFromQuery/); assert.ok(!/useGetCampaignPlansQuery[^;]*createCampaign/.test(b));
    assert.ok(!/createCampaign/.test(read('components/ads/panels/CampaignPlannerPanel.js')));
  });
});
