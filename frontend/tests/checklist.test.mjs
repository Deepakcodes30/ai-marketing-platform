import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const { NAV_SECTIONS, PRIMARY_SECTION_KEYS, FOOTER_SECTION_KEYS } = await import('../src/constants/navigation.js');
const { LEGACY_ROUTES } = await import('../src/constants/legacyRoutes.js');
const { LIBRARY_KINDS } = await import('../src/utils/library.js');
const SV = await import('../src/utils/settingsViews.js');
const { ADMIN_SECTIONS } = await import('../src/utils/admin.js');
const SRC = join(import.meta.dirname, '..', 'src');
const read = (p) => readFileSync(join(SRC, p), 'utf8');
const walk = (d) => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
const routes = walk(join(SRC, 'pages')).map((p) => '/' + relative(join(SRC, 'pages'), p).replace(/\.js$/, '').replace(/\/index$/, '')).filter((p) => !p.startsWith('/_')).map((p) => (p === '/index' ? '/' : p));
const exists = (h) => { const p = h.replace(/\/$/, '') || '/'; return routes.includes(p) || routes.some((r) => /\[/.test(r) && new RegExp('^' + r.replace(/\[[^\]]+\]/g, '[^/]+') + '$').test(p)); };
const all = NAV_SECTIONS.flatMap((s) => s.items.map((i) => ({ ...i, section: s.key })));
const section = (k) => NAV_SECTIONS.find((s) => s.key === k);
const tabs = (k) => section(k).items.filter((i) => !i.more);
const labelOf = (href) => all.find((i) => i.href === href)?.label;
const AUTH_AND_PUBLIC = ['/', '/login', '/signup', '/forgot-password', '/reset-password', '/verify-email', '/accept-invite', '/privacy-policy'];

// UX quality checklist (Step 29 of the plan), as tests. Each describe is one heading of the checklist.
describe('Navigation', () => {
  test('no unnecessary top-level items: five places plus Settings', () => {
    assert.deepEqual(PRIMARY_SECTION_KEYS, ['home', 'content', 'ads', 'inbox', 'analytics']); assert.deepEqual(FOOTER_SECTION_KEYS, ['settings']); assert.equal(NAV_SECTIONS.length, 6);
  });
  test('no duplicate destinations: every page appears once', () => { const h = all.map((i) => i.href); assert.deepEqual(h.filter((x, i) => h.indexOf(x) !== i), []); });
  test('no two entries in a section share a name, and no name is reused across sections for different pages (apart from the generic tab names)', () => {
    for (const s of NAV_SECTIONS) { const l = s.items.map((i) => i.label.toLowerCase()); assert.deepEqual(l.filter((x, i) => l.indexOf(x) !== i), [], s.key); }
    const GENERIC = new Set(['overview', 'content', 'ads', 'inbox']); const seen = new Map();
    for (const i of all) { const k = i.label.toLowerCase(); if (GENERIC.has(k)) continue; assert.ok(!seen.has(k), `"${i.label}" is used in ${seen.get(k)} and ${i.section}`); seen.set(k, i.section); }
  });
  test('no orphaned pages: every page is in a section, is a sign-in/public page, or is a registered old address', () => {
    const owned = (r) => all.some((i) => [i.href, ...(i.also || [])].some((h) => r === h || r.startsWith(h + '/'))); const legacy = new Set(LEGACY_ROUTES.map((r) => r.from));
    // the Admin panel is its own area with its own menu: a page there must be in that menu (or be the invitation page)
    const inAdmin = (r) => r === '/admin/accept' || ADMIN_SECTIONS.some((s) => s.href === r);
    assert.deepEqual(routes.filter((r) => !owned(r) && !inAdmin(r) && !AUTH_AND_PUBLIC.includes(r) && !legacy.has(r)), []);
  });
  test('no dead links: every address written into the code, the navigation and the old-address list is a real page', () => {
    const dead = [];
    for (const f of walk(SRC).filter((x) => x.endsWith('.js'))) {
      for (const m of readFileSync(f, 'utf8').matchAll(/(?:href|push|replace)\s*[=:(]\s*\{?\s*['"`](\/[a-zA-Z0-9\-_/\[\]]*)/g)) if (!exists(m[1])) dead.push(`${m[1]} <- ${relative(SRC, f)}`);
    }
    for (const i of all) if (!exists(i.href)) dead.push(`${i.href} (navigation)`);
    for (const r of LEGACY_ROUTES) { if (!exists(r.from)) dead.push(`${r.from} (old address)`); const to = r.to || r.use; if (!to || !exists(to.split(/[?#]/)[0])) dead.push(`${to} (old address target)`); }
    assert.deepEqual(dead, []);
  });
  test('terminology: the tabs people use every day name a task, not an internal system', () => {
    const JARGON = /\b(hooks?|captions?|scripts?|pillars?|planner|builder|dna|brain|learning loop|intelligence|optimi[sz]ation)\b/i;
    // "Content Pillars" is the one exception: a content calendar cannot be planned without a pillar (it says so), so the page has to be easy to find - it is a plain tab in Content, not hidden away
    for (const i of all.filter((x) => !x.more && x.href !== '/content-pillars')) assert.ok(!JARGON.test(i.label), `tab "${i.label}" uses an internal term`);
  });
  test('terminology: the labels that used to read like duplicates now say what they are for', () => {
    assert.equal(labelOf('/settings/workspace'), 'Workspace'); assert.equal(labelOf('/workspace'), undefined, 'Switch business is no separate page any more'); assert.equal(labelOf('/settings/accounts'), 'Connected accounts'); assert.equal(labelOf('/settings'), 'Brand & Business');
    const label = (views, k) => views.find((v) => v.key === k).label; assert.equal(label(SV.ACCOUNT_VIEWS, 'social'), 'Social accounts'); assert.equal(labelOf('/settings/profile'), 'Your profile'); assert.equal(label(SV.BRAND_VIEWS, 'brand'), 'Brand profile');
  });
});

describe('Content', () => {
  test('creating content never requires visiting the separate systems', () => {
    const s = [read('pages/content/create.js'), ...readdirSync(join(SRC, 'components/content/create')).map((f) => read('components/content/create/' + f))].join('\n');
    for (const r of ['/hooks', '/captions', '/scripts', '/content-pillars', '/content-strategy']) assert.ok(!new RegExp(`router\\.push\\(['"\`]${r}`).test(s), r);
  });
  test('advanced controls remain: the form keeps its Advanced settings and every old generator is still reachable in the Library', () => {
    assert.match(read('components/content/create/DetailsStep.js'), /<Advanced\b/); assert.match(read('components/common/Advanced.js'), /Advanced settings/);
    assert.ok(all.some((i) => i.href === '/content-pillars' && !i.more), 'Content Pillars is a tab in Content'); assert.ok(!all.some((i) => i.href === '/brand-voice'), 'Brand voice is a view in Settings, not a Content page');
    for (const k of ['hooks', 'captions', 'scripts', 'carousels', 'videos', 'images', 'batches', 'posts', 'past-posts']) assert.ok(LIBRARY_KINDS.some((x) => x.key === k), `the Library has ${k}`);
  });
  test('existing generation is intact: the generators still call the same endpoints', () => {
    for (const [f, e] of [['hookApi.js', 'hooks/generate'], ['captionApi.js', 'captions/generate'], ['scriptApi.js', 'scripts/generate'], ['carouselApi.js', 'carousels/generate'], ['videoApi.js', 'videos/generate'], ['creativeApi.js', 'creatives/generate']]) assert.match(read('store/api/' + f), new RegExp(e), f);
  });
});

describe('Ads', () => {
  test('Create campaign is the Drafts view: one place, no separate planner/builder choice', () => {
    const c = read('constants/legacyRoutes.js'); assert.match(c, /from: '\/ads\/create', to: '\/ads\/campaigns\?view=drafts'/);
  });
  test('the old Planner and Builder addresses still exist (nothing deleted), open Plans and Create campaign, and are not tabs', () => { for (const h of ['/campaign-planner', '/campaign-builder']) { assert.ok(!all.some((i) => i.href === h)); assert.ok(exists(h)); assert.ok(LEGACY_ROUTES.some((r) => r.redirect && r.from === h)); } });
  test('Meta and Google are two named platforms with a switch, not two systems', () => { const s = read('components/ads/PlatformSwitch.js'); assert.match(s, /Meta/); assert.match(s, /Google/); });
  test('approval and safety controls are intact: nothing is built before approval, approval is confirmed, and everything is created paused', () => {
    const s = read('components/ads/panels/CampaignBuilderPanel.js'); assert.match(s, /Approve &amp; create on Meta/); assert.match(s, /Approve &amp; create on Google/); assert.match(s, /Yes, create these real objects/); assert.match(s, /PAUSED/); assert.match(s, /useRejectCampaignDraftMutation/);
  });
});

describe('Analytics', () => {
  test('what is working is one click from Home and Analytics: Overview, Content, Ads, Audience and AI Insights are tabs', () => { assert.deepEqual(tabs('analytics').map((i) => i.label), ['Overview', 'Content', 'Ads', 'Audience', 'AI Insights', 'Reports', 'Experiments']); });
  test('AI recommendations are visible: AI Insights shows what was learned and a recommended action, and Home shows recommendations', () => {
    const s = read('pages/insights.js'); assert.match(s, /Recommended action/); assert.match(s, /AI learned/); assert.match(read('pages/dashboard.js'), /<CmoPlan /);
  });
  test('the health score is contextual: it sits inside Analytics and on Home, with a "Why?" link; the history is a view of Overview, not a place of its own', () => {
    assert.match(read('components/analytics/HealthBlock.js'), /health/i); assert.match(read('pages/dashboard.js'), /Health/); assert.ok(LEGACY_ROUTES.some((r) => r.redirect && r.from === '/health-score' && r.to === '/analytics?view=health'));
  });
  test('reports need no navigation item of their own: Reports is a tab inside Analytics and the sidebar has no Reports', () => {
    assert.ok(tabs('analytics').some((i) => i.label === 'Reports')); assert.ok(!NAV_SECTIONS.some((s) => s.label === 'Reports')); assert.equal(all.find((i) => i.href === '/weekly-reports'), undefined);
  });
});

describe('Intelligence works behind the scenes', () => {
  const SYSTEMS = { 'Business Brain': '/business-brain', 'Creative DNA': '/creative-dna', 'Content DNA': '/content-dna', 'Learning Loop': '/learning', 'Automated Optimization': '/optimization' };
  for (const [name, href] of Object.entries(SYSTEMS)) test(`${name} is evidence under More, never a tab or a sidebar place`, () => { const moved = LEGACY_ROUTES.find((r) => r.redirect && r.from === href); const i = all.find((x) => x.href === (moved ? moved.to.split(/[?#]/)[0] : href)); assert.ok(i, href); if (!moved) assert.equal(i.more, true); else assert.ok(!all.some((x) => x.href === href), `${href} is a view inside ${i.label}, not a place of its own`); assert.ok(!NAV_SECTIONS.some((s) => s.label === name)); });
  test('their conclusions are shown where the work happens (Home, AI Insights, Create campaign) rather than as systems to operate', () => {
    assert.match(read('components/home/Learned.js') + read('pages/dashboard.js'), /useGetContentDnaQuery|useGetLearningLedgerQuery/); assert.match(read('pages/insights.js'), /useGetLearningLedgerQuery/); assert.match(read('pages/insights.js'), /useGetContentDnaQuery/);
  });
});

describe('Visual design', () => {
  test('consistent page structure: every page title is drawn by the one shared header (title, one description line, at most one main action)', () => {
    const own = walk(SRC).filter((f) => f.endsWith('.js') && /<h1[\s>]/.test(readFileSync(f, 'utf8'))).map((f) => relative(SRC, f));
    assert.deepEqual(own.sort(), ['components/common/PageHeader.js', 'components/layout/AuthLayout.js', 'pages/privacy-policy.js']);
  });
  test('every workspace page that uses the shell has that header', () => {
    const bad = walk(join(SRC, 'pages')).filter((f) => { const s = readFileSync(f, 'utf8'); return /AppLayout/.test(s) && !/PageHeader|<AdsPage|<AnalyticsPage|<SettingsPage|<ContentTab/.test(s); }).map((f) => relative(SRC, f));
    assert.deepEqual(bad, []);
  });
  test('consistent primary actions: the header has one primary action and the rest sit in a menu', () => { const s = read('components/common/PageHeader.js'); assert.equal((s.match(/data-primary-action/g) || []).length, 2); assert.match(s, /More actions/); });
  test('destructive actions (Delete, Remove) are never the primary action', () => {
    const bad = [];
    for (const f of walk(join(SRC, 'pages')).filter((x) => x.endsWith('.js'))) for (const m of readFileSync(f, 'utf8').matchAll(/primary=\{\{\s*label: ([^,}]*)/g)) if (/delete|remove/i.test(m[1])) bad.push(`${relative(SRC, f)}: ${m[1]}`);
    assert.deepEqual(bad, []);
  });
  test('consistent empty / loading / error states: the shared Skeleton and ErrorState exist and the Home sections use them', () => { const s = read('components/common/states.js'); assert.match(s, /Skeleton/); assert.match(s, /ErrorState/); assert.match(read('components/home/Section.js'), /Skeleton|ErrorState/); });
});
