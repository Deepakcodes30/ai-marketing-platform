import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const i = await import('../src/utils/insights.js');
const { NAV_SECTIONS } = await import('../src/constants/navigation.js');
const { INSIGHT_VIEWS } = await import('../src/utils/analyticsViews.js');
const SRC = join(import.meta.dirname, '..', 'src');
const read = (p) => readFileSync(join(SRC, p), 'utf8');

const ledger = { learnings: [
  { id: 1, claim: 'Close-up product shots beat your average on CTR by 40%.', kind: 'WORKED', status: 'confirmed', platform: 'meta', observations: 3, lastObservedAt: '2026-09-20' },
  { id: 2, claim: 'Question headlines did worse than your average.', kind: 'FAILED', status: 'supported', platform: 'google', observations: 2, lastObservedAt: '2026-09-25' },
  { id: 3, claim: 'Seen once idea', kind: 'WORKED', status: 'hypothesis', platform: 'meta', observations: 1 },
  { id: 4, claim: 'Reversed lesson', kind: 'WORKED', status: 'contradicted', platform: 'meta' },
  { id: 5, claim: 'Stale', kind: 'WORKED', status: 'retired', platform: 'meta' },
  { id: 6, claim: 'Searches containing "gift" converted at 9%.', kind: 'WORKED', status: 'supported', platform: 'google', observations: 1, source: 'experiment', lastObservedAt: '2026-09-28' },
  { id: 7, claim: '', kind: 'WORKED', status: 'confirmed', platform: 'meta' },
] };
const dna = {
  headline: 'Your last 88 days of content suggest educational carousels win.',
  loop: { statement: 'Of 12 posts with final numbers, 7 beat their baseline.' },
  recommendations: [
    { type: 'lean_into', dimension: 'format', value: 'carousel', text: 'Lean into carousels', n: 6, versusRest: 2.1, steering: true },
    { type: 'avoid', dimension: 'hook', value: 'question', text: 'Go easier on question hooks', n: 3, versusRest: 0.5, steering: false },
  ],
  learnings: [{ id: 9, dimension: 'format', value: 'carousel', claim: 'Carousels earned 2.1x the saves of your other posts.', status: 'supported' }],
};
const score = { statements: ['Of 4 campaigns with a decided result, 3 beat their baseline.'] };

describe('ads insights', () => {
  test('only trusted learnings, confirmed first then newest; seen-once, reversed, stale and empty ones never appear', () => {
    assert.deepEqual(i.adsInsights(ledger).map((x) => x.id), ['ads:1', 'ads:6', 'ads:2']);
  });
  test('a worked learning has an action that opens Create campaign with the platform and the claim', () => {
    const a = i.adsInsights(ledger)[0]; assert.equal(a.area, 'Meta ads'); assert.equal(a.action, 'Use this in your next campaign');
    assert.match(a.href, /^\/ads\/campaigns\?view=drafts&platform=meta&goal=Use\+what\+has\+worked\+for\+me%3A\+Close-up/); assert.equal(a.evidence, 'Seen in 3 independent 30-day periods, and again later');
  });
  test('a failed learning says to avoid it and offers no button; controlled tests are labelled', () => {
    const f = i.adsInsights(ledger).find((x) => x.id === 'ads:2'); assert.equal(f.href, null); assert.match(f.action, /^Avoid/); assert.equal(f.area, 'Google ads');
    assert.equal(i.adsInsights(ledger).find((x) => x.id === 'ads:6').source, 'Measured in a controlled test'); assert.equal(i.adsInsights(ledger)[0].source, null);
  });
  test('seen-once ideas become "worth testing", pointing at Experiments', () => { const t = i.testIdeas(ledger); assert.deepEqual(t.map((x) => x.id), ['idea:3']); assert.equal(t[0].href, '/analytics/experiments'); });
  test('nothing in, nothing out', () => { assert.deepEqual(i.adsInsights(null), []); assert.deepEqual(i.adsInsights({}), []); assert.deepEqual(i.testIdeas(undefined), []); });
});

describe('content insights', () => {
  test('the learned line is the ledger claim when there is one, otherwise built from the measured values', () => {
    const c = i.contentInsights(dna); assert.equal(c[0].learned, 'Carousels earned 2.1x the saves of your other posts.'); assert.match(c[1].learned, /^Hook: Question performs worse than your other posts\.$/);
  });
  test('evidence and actions come straight from the recommendation', () => {
    const c = i.contentInsights(dna); assert.equal(c[0].evidence, '6 posts measured, 2.1x your other posts'); assert.equal(c[0].action, 'Lean into carousels'); assert.equal(c[0].href, '/content/create');
    assert.equal(c[1].href, null); assert.match(c[1].note, /Not steering new content yet/); assert.match(c[0].note, /already follows/);
  });
  test('no Content DNA, no content insights', () => { assert.deepEqual(i.contentInsights(null), []); assert.deepEqual(i.contentInsights({ recommendations: [{ type: 'avoid' }] }), []); });
});

describe('the overview', () => {
  test('is it working: ads scorecard first, then the content loop', () => { assert.deepEqual(i.loopStatements(score, dna), ['Of 4 campaigns with a decided result, 3 beat their baseline.', 'Of 12 posts with final numbers, 7 beat their baseline.']); assert.deepEqual(i.loopStatements(null, null), []); });
  test('steering insights rank before ones that are not steering yet', () => {
    const o = i.overview({ ledger, dna, score }); assert.deepEqual(o.items.map((x) => x.rank), [0, 0, 1, 1, 2]);
    assert.equal(o.items[0].id, 'ads:1'); assert.equal(o.items[o.items.length - 1].id, 'content:hook:question'); assert.equal(o.items.length, 5); assert.equal(o.hidden, 0); assert.equal(o.headline, dna.headline); assert.equal(o.ideas.length, 1);
  });
  test('capped, with the rest counted; Home takes the top few', () => { assert.equal(i.overview({ ledger, dna }, { max: 2 }).hidden, 3); assert.equal(i.topInsights({ ledger, dna }, 2).length, 2); });
  test('empty data gives an empty overview', () => { assert.deepEqual(i.overview(), { items: [], hidden: 0, ideas: [], statements: [], headline: null }); });
  test('no number is projected: the text only carries values the systems measured', () => { for (const x of i.overview({ ledger, dna, score }).items) assert.ok(!/posts?\/week|→/.test(`${x.learned} ${x.action} ${x.evidence}`)); });
});

describe('the page, navigation and the systems underneath', () => {
  const page = read('pages/insights.js');
  test('AI Insights is a tab under Analytics; Learning loop and Content DNA are views of it', () => {
    const a = NAV_SECTIONS.find((s) => s.key === 'analytics').items; assert.ok(!a.find((x) => x.href === '/insights').more); assert.ok(!a.some((x) => x.more)); for (const h of ['/learning', '/content-dna']) assert.ok(!a.some((x) => x.href === h)); assert.equal(INSIGHT_VIEWS.map((x) => x.key).join(), 'insights,learning,content-dna');
  });
  test('it reads the existing endpoints and uses the existing refresh steps; approvals and edits do not exist here', () => {
    for (const h of ['useGetLearningLedgerQuery', 'useGetLearningScorecardQuery', 'useGetContentDnaQuery', 'useRefreshLearningLedgerMutation', 'useAssessCampaignsMutation', 'useRefreshContentDnaMutation']) assert.ok(page.includes(h), h);
  });
  test('the user-facing page does not use the technical name', () => { const visible = page.replace(/\/\/.*$/gm, '').replace(/import .*$/gm, ''); assert.ok(!/>[^<{]*Learning Loop[^<]*</.test(visible.replace(/<Link[^>]*view=learning[^>]*>Learning Loop<\/Link>/, ''))); });
  test('Home links to it, and the old pages are unchanged', () => {
    assert.match(read('components/home/Learned.js'), /href: '\/insights'/);
    for (const f of ['components/analytics/panels/LearningPanel.js', 'components/analytics/panels/ContentDnaPanel.js']) assert.ok(!/utils\/insights/.test(read(f)), f);
  });
});
