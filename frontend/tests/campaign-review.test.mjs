import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const r = await import('../src/utils/campaignReview.js');
const SRC = join(import.meta.dirname, '..', 'src');
const read = (p) => readFileSync(join(SRC, p), 'utf8');

const card = (verdict, items = [], counts = {}) => ({
  verdict, counts, note: 'n', items,
  areas: [...new Set(items.map((i) => i.area))].map((key) => ({ key, label: key, count: 1, level: items.filter((i) => i.area === key).reduce((w, i) => (({ block: 0, warn: 1, info: 2, pass: 3 })[i.level] < ({ block: 0, warn: 1, info: 2, pass: 3 })[w] ? i.level : w), 'pass') })),
});
const item = (area, level, title = `${area}-${level}`) => ({ id: `${area}-${level}`, area, level, title, fix: level === 'block' ? 'Do this' : undefined });

describe('a plan that is out of date', () => {
  const err = { status: 409, data: { code: 'PLAN_OUT_OF_DATE', message: 'This saved plan is out of date', details: { planId: 7, changes: [{ field: 'budgetAmount', label: 'The budget is different.', was: '300.00', now: '500.00' }], options: ['replan', 'reuse_as_background'] } } };
  test('is recognised from the server error, with the plan and the changes', () => {
    const o = r.outOfDate(err);
    assert.equal(o.planId, 7); assert.equal(o.changes.length, 1); assert.match(o.message, /out of date/);
    assert.equal(r.changeLine(o.changes[0]), '300.00 → 500.00');
  });
  test('other errors are not mistaken for it', () => {
    assert.equal(r.outOfDate({ status: 409, data: { code: 'SOMETHING_ELSE' } }), null);
    assert.equal(r.outOfDate({ status: 500 }), null);
    assert.equal(r.outOfDate(null), null);
    assert.equal(r.outOfDate(undefined), null);
  });
  test('a missing detail block does not break it', () => assert.deepEqual(r.outOfDate({ data: { code: 'PLAN_OUT_OF_DATE' } }).changes, []));
  test('"use as background" resends the same request with the flag; "make a new plan" drops the plan', () => {
    const req = { organizationId: 1, goalDescription: 'g', campaignPlanId: 7 };
    assert.deepEqual(r.withReuse(req), { ...req, reuseOutdatedPlan: true });
    assert.deepEqual(r.withoutPlan({ ...req, reuseOutdatedPlan: true }), { organizationId: 1, goalDescription: 'g' });
    assert.equal(req.reuseOutdatedPlan, undefined, 'the original is not changed');
  });
  test('a change with no values has no "was → now" line', () => assert.equal(r.changeLine({ label: 'x' }), ''));
});

describe('the scorecard on the page', () => {
  test('a blocked scorecard switches approval off; warnings and no scorecard do not', () => {
    assert.equal(r.canApprove(card('blocked')), false);
    assert.equal(r.canApprove(card('ready_with_warnings')), true);
    assert.equal(r.canApprove(card('ready')), true);
    assert.equal(r.canApprove(null), true);
    assert.equal(r.canApprove(undefined), true);
  });
  test('each verdict has words and a tone', () => {
    assert.equal(r.verdictInfo(card('blocked')).tone, 'blocked');
    assert.match(r.verdictInfo(card('ready')).label, /Ready to approve/);
    assert.equal(r.verdictInfo(card('ready_with_warnings')).tone, 'warn');
    assert.equal(r.verdictInfo(null), null);
  });
  test('items needing a person come first, blockers before warnings; passes and "not checked" are left out', () => {
    const c = card('blocked', [item('copy', 'warn'), item('budget', 'pass'), item('plan', 'block'), item('landing', 'info'), item('goal', 'warn')]);
    assert.deepEqual(r.needsAttention(c).map((i) => i.level), ['block', 'warn', 'warn']);
    assert.deepEqual(r.blockers(c).map((i) => i.area), ['plan']);
    assert.deepEqual(r.needsAttention(null), []);
  });
  test('areas are listed worst first, each with its own items worst first', () => {
    const c = card('blocked', [item('budget', 'pass'), item('copy', 'warn'), item('copy', 'pass'), item('plan', 'block')]);
    const groups = r.byArea(c);
    assert.deepEqual(groups.map((g) => g.key), ['plan', 'copy', 'budget']);
    assert.deepEqual(groups[1].items.map((i) => i.level), ['warn', 'pass']);
  });
  test('the counts line leaves out zeros', () => {
    assert.equal(r.countsLine({ counts: { block: 2, warn: 0, pass: 11, info: 1 } }), '2 to fix · 11 checked · 1 not checked');
    assert.equal(r.countsLine(null), '');
  });
  test('levels have a label and tone; an unknown level reads as not checked', () => {
    assert.equal(r.levelInfo('block').tone, 'blocked');
    assert.equal(r.levelInfo('pass').tone, 'ready');
    assert.equal(r.levelInfo('weird').label, 'Not checked');
  });
});

describe('the optional AI review', () => {
  const review = { areas: [{ area: 'a', verdict: 'good' }, { area: 'b', verdict: 'concern' }], recommendations: [], reviewedAt: '2026-11-22T10:00:00Z', draftUpdatedAt: '2026-11-22T09:59:00Z' };
  test('its price is the server\'s live price, not a number written into the page', () => { assert.equal(r.AI_REVIEW_CREDITS, undefined); assert.match(readFileSync(join(import.meta.dirname, '..', 'src/components/common/CampaignReviewPanel.js'), 'utf8'), /<CreditCost action="campaign_review"/); });
  test('a review is out of date once the draft was changed after it ran', () => {
    assert.equal(r.aiReviewStale(review, { updatedAt: '2026-11-22T09:59:00.500Z' }), false);
    assert.equal(r.aiReviewStale(review, { updatedAt: '2026-11-22T10:05:00Z' }), true);
    assert.equal(r.aiReviewStale(null, { updatedAt: 'x' }), false);
    assert.equal(r.aiReviewStale({ ...review, draftUpdatedAt: null }, { updatedAt: '2026-11-22T10:05:00Z' }), false);
  });
  test('the summary counts concerns', () => {
    assert.equal(r.concerns(review).length, 1);
    assert.equal(r.aiReviewSummary(review), 'The reviewer raised 1 concern.');
    assert.equal(r.aiReviewSummary({ areas: [{ verdict: 'good' }] }), 'The reviewer found no concerns.');
    assert.equal(r.aiReviewSummary({ areas: [{ verdict: 'concern' }, { verdict: 'concern' }] }), 'The reviewer raised 2 concerns.');
    assert.equal(r.aiReviewSummary(null), '');
  });
});

describe('how the plan was used', () => {
  test('current, background-only, departed from, unverified and no plan', () => {
    assert.equal(r.planUseNote({ planFreshness: { status: 'current' }, planAdherence: { objective: { kept: true } } }).tone, 'ready');
    assert.match(r.planUseNote({ planFreshness: { status: 'changed', reusedAsHistory: true }, planAdherence: { asHistory: true } }).text, /background only/);
    const dep = r.planUseNote({ planFreshness: { status: 'current' }, planAdherence: { objective: { planned: 'OUTCOME_SALES', final: 'OUTCOME_TRAFFIC', kept: false, reason: 'No Pixel.' } } });
    assert.equal(dep.tone, 'warn'); assert.match(dep.text, /asked for sales.*uses traffic.*No Pixel/);
    assert.equal(r.planUseNote({ planFreshness: { status: 'unverified' } }).tone, 'off');
    assert.equal(r.planUseNote({}), null);
  });
});

describe('wiring', () => {
  test('the API slices expose the review and the AI review for both platforms', () => {
    const m = read('store/api/campaignBuilderApi.js'); const g = read('store/api/googleCampaignBuilderApi.js');
    assert.match(m, /campaign-drafts\/\$\{draftId\}\/review/); assert.match(m, /campaign-drafts\/\$\{draftId\}\/ai-review/);
    assert.match(g, /google-campaign-drafts\/\$\{draftId\}\/review/); assert.match(g, /google-campaign-drafts\/\$\{draftId\}\/ai-review/);
    assert.match(m, /useGetCampaignReviewQuery/); assert.match(m, /useRunCampaignAiReviewMutation/);
    assert.match(g, /useGetGoogleCampaignReviewQuery/); assert.match(g, /useRunGoogleCampaignAiReviewMutation/);
  });
  test('the builder panel shows the scorecard, holds approval on blockers and offers the out-of-date choice for both platforms', () => {
    const p = read('components/ads/panels/CampaignBuilderPanel.js');
    assert.match(p, /<CampaignReviewPanel[^>]*platform="meta"/); assert.match(p, /<CampaignReviewPanel[^>]*platform="google"/);
    assert.equal((p.match(/<PlanOutOfDate/g) || []).length, 2);
    assert.match(p, /canApprove/);
  });
  test('Create campaign is the Drafts form, so it handles an out-of-date plan there', () => {
    assert.equal(existsSync(join(SRC, 'pages/ads/create.js')) && read('pages/ads/create.js').includes('LegacyRedirect'), true);
  });
});
