import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const h = await import('../src/utils/home.js');
const { NAV_SECTIONS } = await import('../src/constants/navigation.js');
const { legacyRoute } = await import('../src/constants/legacyRoutes.js');
const { redirectTarget } = await import('../src/utils/legacyRoutes.js');
// where an old address now lands: the same destination, reached through its redirect
const via = (href) => { const [path, qs] = href.split('?'); return redirectTarget(path, Object.fromEntries(new URLSearchParams(qs || '')), '') || href; };
const legacyTo = (from) => legacyRoute(from)?.to;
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
      ['escalatedComplaintCount', '/inbox'], ['pendingApprovalCount', '/content/library?type=posts'], ['contentItemsReadyCount', '/content/library?type=batches'], ['draftCampaignCount', '/campaign-builder'], ['googleDraftCampaignCount', '/campaign-builder?platform=google'],
      ['pendingOptimizationCount', '/optimization'], ['activeAnomalyCount', '/meta-ads'], ['unreadInboxCount', '/inbox'], ['unanalyzedAdCount', '/creative-intelligence'], ['unanalyzedGoogleAdCount', '/google-creative-intelligence'],
      ['readyForDnaReport', '/creative-dna'], ['readyForGoogleAdDnaReport', '/google-creative-intelligence'],
    ].map(([k, href]) => [k, via(href)]));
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
    assert.deepEqual(items.map((i) => i.href), ['/social-accounts', '/meta-ads', '/google-ads', '/content/library?type=posts'].map(via));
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
    for (const c of ['SetupList', 'NeedsAttention', 'KpiStrip', 'CmoPlan', 'Learned', 'Health', 'Report']) assert.match(page, new RegExp(`<${c} organizationId`), c);
    assert.match(page, /greeting\(new Date\(\)\.getHours\(\), user\?\.name\)/); assert.match(page, /Here's what/); assert.match(page, /<PageHeader /);
  });
  test('every block takes the organization, and queries are skipped until there is one (workspace isolation)', () => {
    for (const [f, src] of Object.entries(comps)) { if (f === 'Section.js') continue; assert.match(src, /organizationId/, f); assert.ok(/skip/.test(src) || /useNeedsAttention\(organizationId\)/.test(src), `${f} skips its queries without an organization`); }
    assert.match(read('hooks/useNeedsAttention.js'), /skip: !organizationId/);
  });
  test('the detailed pages are still linked from the block that summarises them', () => {
    assert.match(comps['Health.js'], /\/analytics#health/); assert.match(comps['Report.js'], /\/analytics\/reports/); assert.match(comps['AuditFindings.js'], /\/marketing-audit/); assert.match(comps['Learned.js'], /\/insights/); assert.match(comps['Learned.js'], /view=content-dna/);
  });
  test('each block has its own loading, error and empty handling through Section', () => {
    for (const f of ['SetupList', 'NeedsAttention', 'CmoPlan', 'Learned', 'Health', 'Report', 'AuditFindings']) assert.match(comps[`${f}.js`], /<Section /, f);
    assert.match(comps['Section.js'], /ErrorState/); assert.match(comps['Section.js'], /refetch/); assert.match(comps['Section.js'], /Skeleton/); assert.match(read('components/common/states.js'), /Try again/); assert.match(read('components/common/states.js'), /animate-pulse/);
  });
  test('no new endpoint, no data store: Home only uses API clients that already existed', () => {
    const used = new Set(); for (const src of [page, ...Object.values(comps)]) for (const m of src.matchAll(/store\/api\/(\w+)'/g)) used.add(m[1]);
    const existing = new Set(readdirSync(join(SRC, 'store', 'api')).map((f) => f.replace(/\.js$/, ''))); for (const u of used) assert.ok(existing.has(u), u);
    assert.ok(used.size >= 10);
  });
  test('the old pages Home draws on are untouched and still exist', () => {
    for (const p of ['pages/marketing-audit/index.js', 'components/analytics/panels/HealthScorePanel.js', 'components/analytics/panels/MarketingDashboardPanel.js', 'components/analytics/panels/LearningPanel.js', 'components/analytics/panels/ContentDnaPanel.js']) assert.ok(read(p).length > 500, p);
  });
});

describe('the AI CMO plan, as Home shows it', () => {
  const plan = { briefing: 'Two things need you.', briefingSource: 'ai', checkedAt: '2026-11-20T10:00:00Z', businessBrainVersion: 7,
    readiness: [{ key: 'brain', label: 'Business Brain', ready: true, detail: 'v7' }, { key: 'ads', label: 'Ads', ready: false, detail: 'none connected' }],
    items: [
      { key: 'a', kind: 'do', priority: 'low', area: 'strategy', title: 'Low one', why: ['l'] },
      { key: 'h', kind: 'hold', priority: 'high', area: 'media', title: 'Leave it', why: ['wait'], blockedUntil: '2026-12-01' },
      { key: 'b', kind: 'do', priority: 'high', area: 'creative', title: 'High one', why: ['x', 'y'], action: { label: 'Go', href: '/y' } },
      { key: 'c', kind: 'do', priority: 'medium', area: 'experiments', title: 'Medium one', why: [] },
    ] };
  test('what needs a decision is most important first; what is left alone is separate and never mixed in', () => {
    const v = h.planView(plan); assert.deepEqual(v.doing.map((i) => i.key), ['b', 'c', 'a']); assert.deepEqual(v.holding.map((i) => i.key), ['h']);
  });
  test('the briefing, where it came from, and when it was checked are all kept (the Business Brain version is not shown)', () => {
    const v = h.planView(plan); assert.equal(v.briefing, 'Two things need you.'); assert.equal(v.source, 'Briefing written by AI from the plan below'); assert.equal(v.checkedAt, '2026-11-20T10:00:00Z'); assert.equal(v.brainVersion, undefined); assert.equal(v.readiness.length, 2);
    assert.equal(h.planView({ ...plan, briefingSource: 'rules' }).source, 'Briefing written by the platform');
  });
  test('no plan is null, and an empty or odd plan does not throw', () => {
    assert.equal(h.planView(null), null); assert.equal(h.planView(undefined), null);
    const v = h.planView({}); assert.deepEqual([v.doing, v.holding, v.readiness], [[], [], []]); assert.equal(v.brainVersion, undefined); assert.equal(h.planView({ items: [null, { key: 'z', kind: 'do', priority: 'weird' }] }).doing.length, 1);
  });
});

describe('the setup list, as Home shows it', () => {
  const items = Array.from({ length: 10 }, (_, i) => ({ key: `s${i}`, label: `Step ${i}`, description: 'd', complete: i < 4, href: `/p${i}`, count: i }));
  test('collapsed it opens on the next three steps still to do, numbered by their place in the whole list', () => {
    const v = h.setupView(items); assert.deepEqual(v.visible.map((i) => i.number), [5, 6, 7]); assert.equal(v.next.key, 's4'); assert.equal(v.hidden, 7); assert.equal(v.done, 4); assert.equal(v.total, 10); assert.equal(v.percent, 40); assert.equal(v.complete, false);
  });
  test('expanded it lists every step, in order, with its link, description and count', () => {
    const v = h.setupView(items, { showAll: true }); assert.equal(v.visible.length, 10); assert.equal(v.hidden, 0); assert.deepEqual(v.visible.map((i) => i.href), items.map((i) => i.href)); assert.equal(v.visible[3].count, 3); assert.equal(v.visible[0].description, 'd');
  });
  test('a finished list shows nothing collapsed (but can still be opened), and an empty or missing one is harmless', () => {
    const all = items.map((i) => ({ ...i, complete: true })); const v = h.setupView(all); assert.equal(v.complete, true); assert.equal(v.visible.length, 0); assert.equal(v.hidden, 10); assert.equal(v.next, null); assert.equal(v.percent, 100); assert.equal(h.setupView(all, { showAll: true }).visible.length, 10);
    assert.deepEqual([h.setupView([]).total, h.setupView(undefined).percent, h.setupView(null).complete], [0, 0, false]);
  });
});

describe('/cmo and /brand-setup now live on Home with nothing lost', () => {
  const plan = read('components/home/CmoPlan.js'); const setup = read('components/home/SetupList.js'); const page = read('pages/dashboard.js');
  test('Home has both, under the anchors the old addresses redirect to', () => {
    assert.match(plan, /id="plan"/); assert.match(setup, /id="setup"/); assert.match(page, /<CmoPlan /); assert.match(page, /<SetupList /);
  });
  test('everything the AI CMO page did is on Home: briefing and its source, checked date, readiness, what needs a decision, what is left alone, and Refresh plan', () => {
    assert.match(plan, /useGetCmoPlanQuery/); assert.match(plan, /useRefreshCmoPlanMutation/); assert.match(plan, /Refresh plan/); assert.match(plan, /Checking/); assert.match(plan, /view\.briefing/); assert.match(plan, /view\.source/); assert.match(plan, /checked/); assert.ok(!/Business Brain/.test(plan));
    assert.match(plan, /view\.readiness/); assert.match(plan, /view\.doing/); assert.match(plan, /view\.holding/); assert.match(plan, /Deliberately left alone/); assert.match(plan, /Leave alone/); assert.match(plan, /Nothing needs a decision right now/); assert.match(plan, /never changes anything itself/); assert.match(plan, /FormError/);
    for (const area of ['Strategy', 'Creative', 'Media', 'Experiments']) assert.match(plan, new RegExp(`'${area}'`)); assert.match(plan, /item\.action\.href/); assert.match(plan, /blockedUntil/);
  });
  test('everything the Brand Setup page did is on Home: the progress bar and count, every step with its number, tick, count, description and link, and a way to see them all', () => {
    assert.match(setup, /useGetBrandSetupStatusQuery/); assert.match(setup, /progressbar/); assert.match(setup, /of \{v\.total\} done/); assert.match(setup, /item\.number/); assert.match(setup, /<Check /); assert.match(setup, /item\.count/); assert.match(setup, /item\.description/); assert.match(setup, /href=\{item\.href\}/);
    assert.match(setup, /Show all/); assert.match(setup, /#setup/); assert.match(setup, /grounds everything the AI generates/);
  });
  test('both old addresses are thin redirects to those anchors, and the old blocks that overlapped them are gone from Home', () => {
    assert.match(read('pages/cmo/index.js'), /<LegacyRedirect from="\/cmo" \/>/); assert.match(read('pages/brand-setup/index.js'), /<LegacyRedirect from="\/brand-setup" \/>/);
    assert.equal(legacyTo('/cmo'), '/dashboard#plan'); assert.equal(legacyTo('/brand-setup'), '/dashboard#setup');
    for (const gone of ['Recommendations', 'NextActions', 'SetupChecklist']) { assert.ok(!page.includes(`<${gone} `), gone); assert.ok(!existsSync(join(SRC, 'components', 'home', `${gone}.js`)), gone); }
  });
  test('Home has one primary action, and its tabs are Overview, Marketing & content strategy, Goals and Marketing Audit, with no dropdown', () => {
    assert.match(page, /primary=\{\{ label: "Create this week's content", href: '\/content-calendar' \}\}/);
    const home = NAV_SECTIONS.find((s) => s.key === 'home'); assert.deepEqual(home.items.filter((i) => !i.more).map((i) => i.label), ['Overview', 'Marketing & content strategy', 'Goals', 'Marketing Audit']); assert.deepEqual(home.items.filter((i) => i.more), [], 'a dropdown that would hold one link is not worth having: Marketing Audit is a tab');
  });
});
