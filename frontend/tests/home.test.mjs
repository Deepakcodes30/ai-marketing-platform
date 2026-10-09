import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const h = await import('../src/utils/home.js');
const SRC = join(import.meta.dirname, '..', 'src');
const read = (p) => readFileSync(join(SRC, p), 'utf8');

describe('greeting', () => {
  test('follows the hour and uses the first name only', () => {
    assert.equal(h.greeting(9, 'Deepak Chouhan'), 'Good morning, Deepak.'); assert.equal(h.greeting(12, 'A'), 'Good afternoon, A.'); assert.equal(h.greeting(16, 'A'), 'Good afternoon, A.'); assert.equal(h.greeting(17, 'A'), 'Good evening, A.');
    assert.equal(h.greeting(4, 'A'), 'Good evening, A.'); assert.equal(h.greeting(5, 'A'), 'Good morning, A.'); assert.equal(h.greeting(11, 'A'), 'Good morning, A.');
  });
  test('works without a name or an hour', () => { assert.equal(h.greeting(9, ''), 'Good morning.'); assert.equal(h.greeting(9, undefined), 'Good morning.'); assert.equal(h.greeting(undefined, 'Z'), 'Good afternoon, Z.'); assert.equal(h.greeting(9, '   '), 'Good morning.'); });
});

describe('needs attention', () => {
  const all = { escalatedComplaintCount: 1, pendingApprovalCount: 3, contentItemsReadyCount: 2, draftCampaignCount: 1, googleDraftCampaignCount: 1, pendingOptimizationCount: 4, activeAnomalyCount: 1, unreadInboxCount: 5, unanalyzedAdCount: 2, unanalyzedGoogleAdCount: 2, readyForDnaReport: true, readyForGoogleAdDnaReport: true };
  test('every item the old Dashboard listed is still listed, with the same destination', () => {
    const items = h.attentionItems(all);
    assert.deepEqual(items.map((i) => [i.key, i.href]), [
      ['escalatedComplaintCount', '/inbox'], ['pendingApprovalCount', '/scheduler'], ['contentItemsReadyCount', '/content-batches'], ['draftCampaignCount', '/campaign-builder'], ['googleDraftCampaignCount', '/campaign-builder?platform=google'],
      ['pendingOptimizationCount', '/optimization'], ['activeAnomalyCount', '/meta-ads'], ['unreadInboxCount', '/inbox'], ['unanalyzedAdCount', '/creative-intelligence'], ['unanalyzedGoogleAdCount', '/google-creative-intelligence'],
      ['readyForDnaReport', '/creative-dna'], ['readyForGoogleAdDnaReport', '/google-creative-intelligence'],
    ]);
    assert.equal(items.length, 12); assert.equal(items.find((i) => i.key === 'pendingApprovalCount').count, 3); assert.equal(items.find((i) => i.key === 'readyForDnaReport').cta, 'Generate it');
  });
  test('only what is non-zero is listed; nothing means an honest "nothing"', () => {
    assert.deepEqual(h.attentionItems({}), []); assert.deepEqual(h.attentionItems(undefined), []); assert.deepEqual(h.attentionItems({ pendingApprovalCount: 0, unreadInboxCount: 2 }).map((i) => i.key), ['unreadInboxCount']);
    assert.equal(h.attentionHeadline([]), 'Nothing needs your attention right now.'); assert.equal(h.attentionHeadline([1]), '1 thing needs your attention.'); assert.equal(h.attentionHeadline([1, 2, 3]), '3 things need your attention.');
  });
  test('a connection that stopped working comes first; a paused or healthy one is not a problem', () => {
    const items = h.attentionItems({ pendingApprovalCount: 2 }, {
      social: [{ id: 1, platform: 'instagram', accountName: 'brand', status: 'revoked' }, { id: 2, platform: 'facebook', status: 'connected' }, { id: 3, platform: 'tiktok', status: 'paused' }],
      meta: [{ id: 7, status: 'revoked' }, { id: 8, status: 'connected' }], google: [{ id: 9, status: 'revoked' }, { id: 10, status: 'connected' }],
    });
    assert.deepEqual(items.map((i) => i.href), ['/social-accounts', '/meta-ads', '/google-ads', '/scheduler']);
    assert.equal(items[0].label, 'Instagram connection needs reconnecting (brand)'); assert.equal(items[0].cta, 'Reconnect'); assert.equal(items[1].label, 'A Meta ad account lost access');
  });
  test('missing or odd connection lists are tolerated', () => { assert.deepEqual(h.connectionProblems(), []); assert.deepEqual(h.connectionProblems({ social: [null, {}, { platform: 'x' }] }), []); assert.equal(h.connectionProblems({ social: [{ platform: 'weirdnet', status: 'error' }] })[0].label, 'Weirdnet connection needs reconnecting'); });
});

describe('the four numbers', () => {
  const dash = { daysCovered: 30, roas: { value: 2.4 }, spend: { value: 12500 }, revenue: { value: 30000 }, conversionRate: { value: 3.25 }, organicGrowth: { value: 140 }, leads: { value: 7 } };
  const dna = { analysis: { postsMeasured: 24, sufficientData: true }, recommendations: [{ type: 'avoid', text: 'Go easier on x' }, { type: 'lean_into', text: 'Lean into problem-led hooks', value: 'problem_led' }] };
  const tile = (t, k) => t.find((x) => x.key === k);
  test('four tiles, each opens an existing page', () => {
    const t = h.kpiTiles(dash, dna); assert.deepEqual(t.map((x) => x.key), ['content', 'ads', 'audience', 'revenue']); assert.deepEqual(t.map((x) => x.href), ['/analytics/content', '/analytics/ads', '/analytics/audience', '/analytics']);
  });
  test('values and details', () => {
    const t = h.kpiTiles(dash, dna);
    assert.deepEqual([tile(t, 'content').value, tile(t, 'content').detail], ['24 posts measured', 'Doing best: problem-led hooks']);
    assert.deepEqual([tile(t, 'ads').value, tile(t, 'ads').detail], ['2.40x ROAS', '12.5K spent, last 30 days']);
    assert.deepEqual([tile(t, 'audience').value, tile(t, 'audience').detail], ['+140 followers', 'Last 30 days · 7 leads in your inbox']);
    assert.deepEqual([tile(t, 'revenue').value, tile(t, 'revenue').detail], ['30K tracked', 'Through connected ad platforms · 3.3% of clicks convert']);
  });
  test('an unknown number is null with an honest empty line - never zero, never invented', () => {
    for (const t of h.kpiTiles({}, {})) { assert.equal(t.value, null, t.key); assert.equal(t.detail, null, t.key); assert.ok(t.empty.length > 5); }
    for (const t of h.kpiTiles(undefined, undefined)) assert.equal(t.value, null);
    const t = h.kpiTiles({ roas: { value: null }, spend: { value: 0 } }, null); assert.equal(tile(t, 'ads').value, null); assert.equal(h.kpiTiles({ roas: { value: 0 } }, null)[1].value, '0.00x ROAS');
  });
  test('followers can fall as well as rise', () => { assert.equal(tile(h.kpiTiles({ organicGrowth: { value: -12 } }, null), 'audience').value, '-12 followers'); assert.equal(tile(h.kpiTiles({ organicGrowth: { value: 0 } }, null), 'audience').value, '0 followers'); });
  test('leads alone still say something; singular wording', () => {
    assert.equal(tile(h.kpiTiles({ leads: { value: 3 } }, null), 'audience').detail, '3 leads in your inbox'); assert.equal(tile(h.kpiTiles({ leads: { value: 0 } }, null), 'audience').detail, null);
    assert.equal(tile(h.kpiTiles({ organicGrowth: { value: 5 }, leads: { value: 1 } }, null), 'audience').detail, 'Last 30 days · 1 lead in your inbox'); assert.equal(tile(h.kpiTiles({}, { analysis: { postsMeasured: 1 } }), 'content').value, '1 post measured');
  });
  test('content tile: not enough posts says so; no pattern says so', () => {
    assert.equal(tile(h.kpiTiles({}, { analysis: { postsMeasured: 3, sufficientData: false }, recommendations: [] }), 'content').detail, 'Too few posts to see a pattern yet');
    assert.equal(tile(h.kpiTiles({}, { analysis: { postsMeasured: 20, sufficientData: true }, recommendations: [] }), 'content').detail, 'Your posts perform much alike');
  });
  test('large numbers are shortened, small ones are not', () => { assert.equal(tile(h.kpiTiles({ revenue: { value: 1234567 } }, null), 'revenue').value, '1.2M tracked'); assert.equal(tile(h.kpiTiles({ revenue: { value: 9999 } }, null), 'revenue').value, '9,999 tracked'); assert.equal(tile(h.kpiTiles({ revenue: { value: 10000 } }, null), 'revenue').value, '10K tracked'); });
});

describe('recommendations', () => {
  const plan = { items: [
    { key: 'a', kind: 'do', priority: 'low', title: 'Low one', why: ['because low'], action: { label: 'Open', href: '/x' } },
    { key: 'b', kind: 'do', priority: 'high', title: 'High one', why: ['because high', 'second'], action: { label: 'Go', href: '/y' } },
    { key: 'c', kind: 'hold', priority: 'high', title: 'Leave alone', why: ['x'] },
    { key: 'd', kind: 'do', priority: 'medium', title: 'Medium one', why: [] },
  ] };
  const dna = { recommendations: [{ type: 'lean_into', dimension: 'hookAngle', value: 'problem_led', text: 'Lean into problem-led hooks', n: 6, versusRest: 1.4 }, { type: 'avoid', dimension: 'offerType', value: 'discount', text: 'Go easier on discount offers', n: 4, versusRest: 0.6 }, { type: 'lean_into', dimension: 'format', value: 'carousel', text: 'Lean into carousel posts', n: 3, versusRest: 1.25 }, { type: 'lean_into', dimension: 'x', value: 'y', text: 'Lean into third', n: 3, versusRest: 1.3 }] };
  test('high-priority plan items first, then what works in the posts, then the rest; held items are never recommended', () => {
    const r = h.recommendations(plan, dna);
    assert.deepEqual(r.map((x) => x.title), ['High one', 'Lean into problem-led hooks', 'Lean into carousel posts', 'Medium one']);
    assert.ok(!r.some((x) => x.title === 'Leave alone'));
  });
  test('content findings say what happened in plain numbers and lead to creating content; "avoid" findings are not pushed as recommendations', () => {
    const r = h.recommendations({ items: [] }, dna); assert.equal(r.length, 2);
    assert.equal(r[0].why, '6 of your posts earned 40% more engagement than your others.'); assert.deepEqual(r[0].action, { label: 'Create content', href: '/content-calendar' }); assert.ok(!r.some((x) => /discount/.test(x.title)));
  });
  test('a plan item keeps its own first reason and action; none is invented', () => {
    const r = h.recommendations(plan, null); assert.equal(r[0].why, 'because high'); assert.deepEqual(r[0].action, { label: 'Go', href: '/y' }); assert.equal(r.find((x) => x.title === 'Medium one').why, ''); assert.equal(r.find((x) => x.title === 'Medium one').action, null);
  });
  test('capped, and empty when there is nothing', () => { assert.equal(h.recommendations(plan, dna, { max: 2 }).length, 2); assert.deepEqual(h.recommendations(null, null), []); assert.deepEqual(h.recommendations({}, {}), []); });
  test('a ratio of 1 or below gives no percentage claim', () => { assert.equal(h.recommendations(null, { recommendations: [{ type: 'lean_into', text: 'Lean into x', value: 'x', n: 3, versusRest: 1 }] })[0].why, 'Seen in 3 of your posts.'); });
});

describe('next best actions', () => {
  const plan = { items: [{ key: 'p1', kind: 'do', priority: 'medium', title: 't', action: { label: 'Open Marketing Goals', href: '/marketing-goals' } }, { key: 'p2', kind: 'do', priority: 'high', title: 't', action: { label: 'Connect an ad account', href: '/meta-ads' } }, { key: 'h', kind: 'hold', title: 't', action: { label: 'See', href: '/optimization' } }] };
  test('what is waiting on you first, then the next setup step, then the plan', () => {
    const a = h.nextActions({ attn: { pendingApprovalCount: 3, pendingOptimizationCount: 1 }, checklist: [{ key: 'social', label: 'Connect a social account', complete: false, href: '/social-accounts' }], plan });
    assert.deepEqual(a.map((x) => x.label), ['Review 3 posts awaiting approval', 'Review campaign optimization', 'Connect a social account', "Create this week's content"]);
  });
  test('creating content always has a place; with nothing else it is the only action', () => {
    assert.deepEqual(h.nextActions({}).map((x) => x.href), ['/content-calendar']); assert.deepEqual(h.nextActions().map((x) => x.label), ["Create this week's content"]);
    const full = h.nextActions({ attn: { pendingApprovalCount: 1, contentItemsReadyCount: 1, pendingOptimizationCount: 1, draftCampaignCount: 1 }, plan });
    assert.equal(full.length, 4); assert.equal(full[3].href, '/content-calendar');
  });
  test('wording is singular or plural; a held plan item is never an action; the same page is not offered twice', () => {
    assert.equal(h.nextActions({ attn: { pendingApprovalCount: 1 } })[0].label, 'Review 1 post awaiting approval'); assert.equal(h.nextActions({ attn: { contentItemsReadyCount: 1 } })[0].label, 'Review 1 generated post');
    const a = h.nextActions({ plan, checklist: [] }); assert.ok(!a.some((x) => x.href === '/optimization')); assert.deepEqual(a.map((x) => x.href), ['/meta-ads', '/marketing-goals', '/content-calendar']);
    const d = h.nextActions({ attn: { pendingApprovalCount: 1 }, plan: { items: [{ key: 'z', kind: 'do', priority: 'high', action: { label: 'x', href: '/scheduler' } }] } }); assert.equal(d.filter((x) => x.href === '/scheduler').length, 1);
  });
  test('Google drafts send you to the Google builder; Meta drafts to the plain one', () => { assert.equal(h.nextActions({ attn: { googleDraftCampaignCount: 1 } })[0].href, '/campaign-builder?platform=google'); assert.equal(h.nextActions({ attn: { draftCampaignCount: 1, googleDraftCampaignCount: 1 } })[0].href, '/campaign-builder'); });
  test('only the first unfinished setup step is offered', () => { const a = h.nextActions({ checklist: [{ key: 'a', label: 'Done', complete: true, href: '/a' }, { key: 'b', label: 'Do B', complete: false, href: '/b' }, { key: 'c', label: 'Do C', complete: false, href: '/c' }] }); assert.deepEqual(a.map((x) => x.label), ['Do B', "Create this week's content"]); });
});

describe('what the AI has learned', () => {
  const ledger = { learnings: [
    { id: 1, claim: 'Seen once', status: 'hypothesis', lastObservedAt: '2026-09-01' }, { id: 2, claim: 'Supported newer', status: 'supported', lastObservedAt: '2026-09-20' }, { id: 3, claim: 'Confirmed', status: 'confirmed', lastObservedAt: '2026-08-01' },
    { id: 4, claim: 'Reversed', status: 'contradicted' }, { id: 5, claim: 'Stale', status: 'retired' }, { id: 6, claim: 'Supported older', status: 'supported', lastObservedAt: '2026-09-01' }, { id: 7, claim: '', status: 'confirmed' }, { id: 8, claim: 'Supported newest', status: 'supported', lastObservedAt: '2026-09-30' },
  ] };
  test('only trusted learnings, confirmed before supported, newest first, capped at three', () => { assert.deepEqual(h.learned(ledger, null).items.map((i) => i.id), [3, 8, 2]); });
  test('seen-once, reversed, stale and empty claims never appear as learned', () => { const ids = h.learned(ledger, null, { max: 10 }).items.map((i) => i.id); for (const bad of [1, 4, 5, 7]) assert.ok(!ids.includes(bad), String(bad)); });
  test('the Content DNA headline rides along, and nothing is made up when there is nothing', () => { assert.equal(h.learned(null, { headline: 'Your last 90 days suggest...' }).headline, 'Your last 90 days suggest...'); assert.deepEqual(h.learned(null, null), { headline: null, items: [] }); assert.deepEqual(h.learned({}, {}), { headline: null, items: [] }); });
});

describe('marketing health', () => {
  const s = (o) => ({ overallScore: 78, createdAt: '2026-10-01', contentScore: 90, adsScore: 55, conversionScore: null, retentionScore: 70, brandScore: 82, customerAcquisitionScore: null, supportingData: { dimensionsIncludedInOverall: 4 }, ...o });
  test('score, tone, strongest and weakest of the areas that have data, change since last time', () => {
    const r = h.healthSummary([s(), s({ overallScore: 70 })]);
    assert.deepEqual([r.score, r.tone, r.change, r.basedOn], [78, 'good', 8, 4]); assert.deepEqual(r.strongest, { label: 'Content', score: 90 }); assert.deepEqual(r.weakest, { label: 'Ads', score: 55 });
  });
  test('tone thresholds match the Health Score page: 70 good, 40 fair, below poor', () => { assert.equal(h.scoreTone(70), 'good'); assert.equal(h.scoreTone(69), 'fair'); assert.equal(h.scoreTone(40), 'fair'); assert.equal(h.scoreTone(39), 'poor'); });
  test('no score, no summary; a single area has no weakest or strongest; no history means no change', () => {
    assert.equal(h.healthSummary([]), null); assert.equal(h.healthSummary(undefined), null); assert.equal(h.healthSummary([{ overallScore: null }]), null);
    const one = h.healthSummary([s({ contentScore: 60, adsScore: null, retentionScore: null, brandScore: null })]); assert.equal(one.weakest, null); assert.equal(one.strongest, null); assert.equal(one.change, null);
  });
  test('a missing score is not a zero score, in the audit either', () => { assert.equal(h.healthSummary([{ overallScore: '' }]), null); assert.equal(h.healthSummary([s(), { overallScore: null }]).change, null); const a = h.auditFindings([{ overallScore: null, dimensions: { brand: { available: true, score: null, summary: 'x' }, seo: { available: true, score: 0, summary: 'bad' } } }]); assert.deepEqual(a.findings.map((f) => f.key), ['seo']); assert.equal(a.score, null); });
  test('a score of zero is a score', () => { assert.equal(h.healthSummary([s({ overallScore: 0 })]).score, 0); assert.equal(h.healthSummary([s({ overallScore: 0 })]).tone, 'poor'); });
});

describe('weekly report and audit', () => {
  test('the report is cut to the first sentence of each part, long ones are shortened', () => {
    const r = h.reportSummary([{ periodStart: '2026-10-01', periodEnd: '2026-10-07', whatHappened: 'Reach grew 12%. Spend was flat.', whatWeLearned: 'Carousels win. More soon.', whatToDoNext: 'Post more carousels! Then review.' }, { whatHappened: 'older' }]);
    assert.deepEqual([r.happened, r.learned, r.next], ['Reach grew 12%.', 'Carousels win.', 'Post more carousels!']);
    const long = h.reportSummary([{ whatHappened: `${'word '.repeat(100)}end` }]); assert.ok(long.happened.length <= 240 && long.happened.endsWith('…'));
    assert.equal(h.reportSummary([]), null); assert.equal(h.reportSummary(undefined), null); assert.equal(h.reportSummary([{ whatHappened: null }]).happened, '');
  });
  const audit = { overallScore: 61, createdAt: '2026-10-02', categoriesScored: 4, dimensions: {
    brand: { available: true, score: 80, summary: 'Brand ok', weaknesses: [], recommendations: ['Refresh logo'] },
    website: { available: true, score: 35, summary: 'Slow', weaknesses: ['Pages load slowly', 'b'], recommendations: [] },
    content: { available: false, reason: 'no data', score: 10 }, social: { available: true, score: 50, summary: 'Quiet', weaknesses: [], recommendations: [] },
    advertising: { available: true, score: 20, summary: '', weaknesses: [], recommendations: [] },
  } };
  test('the weakest available areas, with the first thing to fix; unavailable and wordless areas never become findings', () => {
    const a = h.auditFindings([audit]); assert.deepEqual(a.findings.map((f) => [f.key, f.score, f.text]), [['website', 35, 'Pages load slowly'], ['social', 50, 'Quiet'], ['brand', 80, 'Refresh logo']]);
    assert.ok(!a.findings.some((f) => f.key === 'content' || f.key === 'advertising')); assert.equal(a.score, 61); assert.equal(h.auditFindings([audit], { max: 1 }).findings.length, 1);
  });
  test('no audit, no section', () => { assert.equal(h.auditFindings([]), null); assert.equal(h.auditFindings(undefined), null); assert.equal(h.auditFindings([{ overallScore: 5 }]), null); });
});

describe('the Home page itself', () => {
  const page = read('pages/dashboard.js');
  const comps = Object.fromEntries(readdirSync(join(SRC, 'components', 'home')).map((f) => [f, read(`components/home/${f}`)]));
  test('answers the five questions with one block each, in a calm order', () => {
    for (const c of ['NeedsAttention', 'KpiStrip', 'Recommendations', 'NextActions', 'Learned', 'Health', 'Report']) assert.match(page, new RegExp(`<${c} organizationId`), c);
    assert.match(page, /greeting\(new Date\(\)\.getHours\(\), user\?\.name\)/); assert.match(page, /Here's what/); assert.match(page, /<PageHeader /);
  });
  test('every block takes the organization, and queries are skipped until there is one (workspace isolation)', () => {
    for (const [f, src] of Object.entries(comps)) { if (f === 'Section.js') continue; assert.match(src, /organizationId/, f); assert.ok(/skip/.test(src) || /useNeedsAttention\(organizationId\)/.test(src), `${f} skips its queries without an organization`); }
    assert.match(read('hooks/useNeedsAttention.js'), /skip: !organizationId/);
  });
  test('the detailed pages are still linked from the block that summarises them', () => {
    assert.match(comps['Recommendations.js'], /href: '\/cmo'/); assert.match(comps['Health.js'], /\/analytics#health/); assert.match(comps['Report.js'], /\/analytics\/reports/); assert.match(comps['AuditFindings.js'], /\/marketing-audit/); assert.match(comps['Learned.js'], /\/insights/); assert.match(comps['Learned.js'], /\/content-dna/);
  });
  test('each block has its own loading, error and empty handling through Section', () => {
    for (const f of ['NeedsAttention', 'Recommendations', 'NextActions', 'Learned', 'Health', 'Report', 'AuditFindings']) assert.match(comps[`${f}.js`], /<Section /, f);
    assert.match(comps['Section.js'], /ErrorState/); assert.match(comps['Section.js'], /refetch/); assert.match(comps['Section.js'], /Skeleton/); assert.match(read('components/common/states.js'), /Try again/); assert.match(read('components/common/states.js'), /animate-pulse/);
  });
  test('no new endpoint, no data store: Home only uses API clients that already existed', () => {
    const used = new Set(); for (const src of [page, ...Object.values(comps)]) for (const m of src.matchAll(/store\/api\/(\w+)'/g)) used.add(m[1]);
    const existing = new Set(readdirSync(join(SRC, 'store', 'api')).map((f) => f.replace(/\.js$/, ''))); for (const u of used) assert.ok(existing.has(u), u);
    assert.ok(used.size >= 10);
  });
  test('the old pages Home draws on are untouched and still exist', () => {
    for (const p of ['cmo/index.js', 'health-score/index.js', 'weekly-reports/index.js', 'marketing-audit/index.js', 'marketing-dashboard/index.js', 'learning.js', 'content-dna/index.js']) assert.ok(read(`pages/${p}`).length > 500, p);
  });
});
