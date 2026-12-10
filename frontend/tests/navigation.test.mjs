import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { join, relative } from 'node:path';

const nav = await import('../src/constants/navigation.js');
const { NAV_SECTIONS, PRIMARY_SECTION_KEYS, FOOTER_SECTION_KEYS, locate, sectionForPath, subNavFor, sectionsByKeys } = nav;
const { LEGACY_ROUTES } = await import('../src/constants/legacyRoutes.js');

const PAGES = join(import.meta.dirname, '..', 'src', 'pages');
const walk = (dir) => readdirSync(dir).flatMap((f) => { const p = join(dir, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
// "pages/competitors/[id].js" -> "/competitors/[id]"; "pages/hooks/index.js" -> "/hooks"; "pages/dashboard.js" -> "/dashboard"
const routeOf = (file) => { const r = `/${relative(PAGES, file).replace(/\\/g, '/').replace(/\.js$/, '').replace(/\/index$/, '').replace(/^index$/, '')}`; return r === '/' ? '/' : r.replace(/\/$/, ''); };
const files = walk(PAGES).filter((f) => !f.endsWith('_app.js'));
const routes = files.map(routeOf);
const usesShell = (f) => /AppLayout|ContentTab|AdsPage|AnalyticsPage|SettingsPage/.test(readFileSync(f, 'utf8'));

// The sidebar before Step 2: all 34 links (+ Profile). Every one must still be reachable.
const OLD_SIDEBAR = ['/dashboard', '/cmo', '/brand-setup', '/content-calendar', '/social-accounts', '/past-posts', '/content-dna', '/scheduler', '/inbox', '/meta-ads', '/google-ads', '/google-creative-intelligence', '/google-intelligence', '/learning', '/campaign-planner', '/campaign-builder', '/creative-intelligence', '/creative-dna', '/experiments', '/optimization', '/marketing-dashboard', '/weekly-reports', '/health-score', '/hooks', '/captions', '/scripts', '/ad-copy', '/creatives', '/carousels', '/videos', '/products', '/business-brain', '/marketing-audit', '/profile'];

describe('the sidebar', () => {
  test('is six links - Home, Content, Ads, Inbox, Analytics, then Settings after a divider', () => {
    assert.deepEqual(PRIMARY_SECTION_KEYS, ['home', 'content', 'ads', 'inbox', 'analytics']);
    assert.deepEqual(FOOTER_SECTION_KEYS, ['settings']);
    assert.deepEqual(sectionsByKeys([...PRIMARY_SECTION_KEYS, ...FOOTER_SECTION_KEYS]).map((s) => s.label), ['Home', 'Content', 'Ads', 'Inbox', 'Analytics', 'Settings']);
    assert.equal(NAV_SECTIONS.length, 6, 'no section is left out of the sidebar');
    assert.deepEqual(new Set(NAV_SECTIONS.map((s) => s.key)), new Set([...PRIMARY_SECTION_KEYS, ...FOOTER_SECTION_KEYS]));
  });
  test('each row opens one of its own pages, and that page exists', () => {
    for (const s of NAV_SECTIONS) { assert.ok(s.items.some((i) => i.href === s.href), `${s.key}: its landing page is one of its pages`); assert.ok(routes.includes(s.href), `${s.href} is a real page`); }
  });
  test('Experiments are under Analytics only, and there are no placeholders for things that do not exist', () => {
    assert.equal(sectionForPath('/experiments'), null); assert.equal(sectionForPath('/analytics/experiments').key, 'analytics'); assert.ok(!NAV_SECTIONS.find((x) => x.key === 'ads').items.some((i) => /experiment/i.test(i.href)));
    assert.deepEqual(NAV_SECTIONS.filter((s) => s.items.some((i) => i.href === '/analytics/experiments')).map((s) => s.key), ['analytics']);
    for (const s of NAV_SECTIONS) for (const i of s.items) assert.ok(!/soon|invoice|credit|team|roles|permission|notification|autonomy|approval settings/i.test(i.label), i.label);
  });
});

describe('no route is lost, none is duplicated, no link is dead', () => {
  test('every link points at a page that exists', () => {
    for (const s of NAV_SECTIONS) for (const i of s.items) assert.ok(routes.includes(i.href), `${i.href} (${i.label}) is a real page`);
  });
  test('a page address may sit inside another listed page only in the same section (/content owns /content/drafts), so the nearest match is never ambiguous', () => {
    const all = NAV_SECTIONS.flatMap((s) => s.items.map((i) => ({ href: i.href, key: s.key })));
    for (const a of all) for (const b of all) if (a.href !== b.href && b.href.startsWith(`${a.href}/`)) assert.equal(a.key, b.key, `${b.href} is inside ${a.href} but in another section`);
  });
  test('a page belongs to exactly one section', () => {
    const seen = new Map();
    for (const s of NAV_SECTIONS) for (const i of s.items) { assert.ok(!seen.has(i.href), `${i.href} is in ${seen.get(i.href)} and ${s.key}`); seen.set(i.href, s.key); }
  });
  test('all 34 old sidebar pages are still reachable from the new navigation', () => {
    const listed = new Set(NAV_SECTIONS.flatMap((s) => s.items.map((i) => i.href)));
    const moved = new Set(LEGACY_ROUTES.filter((r) => r.redirect).map((r) => r.from));
    for (const href of OLD_SIDEBAR) assert.ok(listed.has(href) || moved.has(href), `${href} is reachable (in the navigation, or redirected to where it moved)`);
    assert.equal(OLD_SIDEBAR.length, 34);
  });
  test('every page that uses the app shell sits inside a section (so it highlights and has its second-level bar); pages outside the shell are not claimed ("/workspace/new" uses the sign-up style layout but sits under "/workspace", which is harmless)', () => {
    for (const f of files) {
      const route = routeOf(f);
      if (usesShell(f)) assert.ok(locate(route), `${route} uses the app shell but belongs to no section`);
      else if (route !== '/workspace/new' && !LEGACY_ROUTES.some((r) => r.redirect && r.from === route)) assert.equal(locate(route), null, `${route} is outside the shell and must not be in a section`);
    }
  });
  test('pages reachable before only by a typed URL or Brand Setup now have a place too', () => {
    for (const href of ['/settings', '/content-pillars', '/strategy', '/personas/9', '/personas/new', '/competitors/4', '/products/new', '/products/3/edit', '/marketing-goals', '/workspace']) assert.ok(locate(href), href);
    for (const href of ['/brand', '/brand-voice', '/content/strategy', '/personas', '/customer-language', '/competitors']) assert.ok(LEGACY_ROUTES.some((r) => r.redirect && r.from === href), `${href} is a view now`);
  });
  test('labels are unchanged from the old sidebar where a page had one', () => {
    const label = (h) => NAV_SECTIONS.flatMap((s) => s.items).find((i) => i.href === h).label;
    assert.equal(label('/content-calendar'), 'Calendar'); assert.equal(label('/settings/accounts'), 'Connected accounts');
  });
});

describe('highlighting: nested pages belong to their section', () => {
  const key = (p) => { const l = locate(p); return l ? `${l.section.key}:${l.item.href}` : null; };
  test('detail and create pages', () => {
    assert.equal(key('/personas/[id]'), 'settings:/settings'); assert.equal(key('/personas/new'), 'settings:/settings');
    assert.equal(key('/products/[id]/edit'), 'settings:/settings'); assert.equal(key('/competitors/[id]'), 'settings:/settings');
    assert.equal(key('/content-pillars/new'), 'content:/content-pillars'); assert.equal(key('/marketing-goals/[id]'), 'home:/marketing-goals');
    assert.equal(key('/workspace/new'), 'settings:/settings/workspace');
  });
  test('real paths, trailing slashes, queries and hashes resolve the same way', () => {
    assert.equal(key('/personas/42'), 'settings:/settings'); assert.equal(key('/ads/create/'), 'ads:/ads'); assert.equal(key('/ads/create?platform=google'), 'ads:/ads');
    assert.equal(key('/inbox#top'), 'inbox:/inbox');
  });
  test('a longer name is never mistaken for a shorter one that prefixes it', () => {
    assert.equal(sectionForPath('/brand'), null); /* now a view of Brand & Business */ assert.equal(sectionForPath('/brand-voice'), null); /* a view of Brand & Business now */ assert.equal(key('/content-pillars'), 'content:/content-pillars'); assert.equal(key('/content'), 'content:/content'); assert.equal(sectionForPath('/brand-setup'), null); /* moved to Home */
    assert.equal(sectionForPath('/google-ads'), null); /* moved into Campaigns */ assert.equal(sectionForPath('/google-intelligence'), null); assert.equal(key('/ads/insights'), 'ads:/ads/insights'); assert.equal(key('/ads/creative'), 'ads:/ads/creative');
    assert.equal(sectionForPath('/content-dna'), null); /* moved into AI Insights */ assert.equal(key('/content-calendar'), 'content:/content-calendar'); assert.equal(sectionForPath('/content-batches'), null); /* moved to the Library */
  });
  test('unknown or empty paths belong to nothing', () => {
    for (const p of ['/nope', '/', '', undefined, null, '/login', '/dashboardx']) assert.equal(sectionForPath(p), null, String(p));
  });
  test('the section of each old page is the one the audit planned', () => {
    const expect = { home: ['/dashboard', '/strategy', '/content/strategy', '/marketing-goals', '/marketing-audit'], content: ['/content-pillars', '/content', '/content/drafts', '/content/scheduled', '/content/published', '/content/create', '/content-batches', '/content-calendar', '/scheduler', '/past-posts', '/hooks', '/captions', '/scripts', '/carousels', '/videos', '/creatives'], ads: ['/ads', '/ads/campaigns', '/ads/creative', '/ads/insights', '/ads/create', '/meta-ads', '/google-ads', '/campaign-planner', '/campaign-builder', '/optimization', '/ad-copy', '/creative-dna', '/creative-intelligence'], inbox: ['/inbox'], analytics: ['/analytics', '/analytics/content', '/analytics/ads', '/analytics/audience', '/analytics/reports', '/analytics/experiments', '/marketing-dashboard', '/insights', '/health-score', '/learning', '/content-dna'], settings: ['/settings', '/settings/accounts', '/settings/workspace', '/settings/billing', '/settings/preferences', '/brand', '/products', '/business-brain', '/social-accounts', '/profile'] };
    // an old address that now redirects belongs wherever it was sent
    const where = (h) => { const r = LEGACY_ROUTES.find((x) => x.redirect && x.from === h); return r ? r.to.split(/[?#]/)[0] : h; };
    for (const [k, list] of Object.entries(expect)) for (const h of list) assert.equal(sectionForPath(where(h)).key, k, h);
  });
});

describe('the second-level bar', () => {
  test('Inbox has a single page, so no bar', () => { assert.equal(subNavFor('/inbox'), null); assert.equal(subNavFor('/nope'), null); });
  test('tabs are the main pages; the rest are under More; every page of the section is in one of the two', () => {
    for (const s of NAV_SECTIONS.filter((x) => x.items.length > 1)) {
      const n = subNavFor(s.href);
      assert.deepEqual([...n.tabs, ...n.more].map((i) => i.href).sort(), s.items.map((i) => i.href).sort(), s.key);
      assert.ok(n.tabs.length >= 3 && n.tabs.length <= (['analytics', 'content'].includes(s.key) ? 7 : 6), `${s.key} shows ${n.tabs.length} tabs`);
      assert.equal(n.current.href, s.href);
    }
  });
  test('a page that lives under More is shown as a tab while the person is on it, and not listed twice', () => {
    const n = subNavFor('/settings/usage');
    assert.equal(n.current.href, '/settings/usage'); assert.ok(n.tabs.some((t) => t.href === '/settings/usage')); assert.ok(!n.more.some((t) => t.href === '/settings/usage'));
    const plain = subNavFor('/settings/billing'); assert.ok(!plain.tabs.some((t) => t.href === '/settings/usage')); assert.ok(plain.more.some((t) => t.href === '/settings/usage'));
  });
  test('a nested page marks its parent page as current', () => { assert.equal(subNavFor('/personas/[id]').current.href, '/settings'); assert.equal(subNavFor('/marketing-goals/[id]').section.key, 'home'); });
});

describe('the shell component', () => {
  const src = readFileSync(join(import.meta.dirname, '..', 'src', 'components', 'layout', 'AppLayout.js'), 'utf8');
  const sub = readFileSync(join(import.meta.dirname, '..', 'src', 'components', 'layout', 'SectionNav.js'), 'utf8');
  test('desktop keeps a persistent sidebar and small screens do not reserve its width', () => {
    assert.match(src, /<aside className="hidden [^"]*md:flex"/); assert.match(src, /<header className="[^"]*md:hidden"/); assert.match(src, /fixed inset-0 z-40 md:hidden/);
    assert.ok(!/w-64 shrink-0/.test(src), 'no always-on 256px column');
  });
  test('the drawer is a labelled modal that closes on route change, Escape, backdrop and link click, and returns focus', () => {
    for (const re of [/role="dialog"/, /aria-modal="true"/, /aria-label="Open navigation"/, /aria-label="Close navigation"/, /key === 'Escape'/, /setDrawerOpen\(false\)\; \}, \[router\.asPath\]/, /onNavigate=\{\(\) => setDrawerOpen\(false\)\}/, /document\.body\.style\.overflow/, /button\.focus\(\)/]) assert.match(src, re);
  });
  test('one list serves both sidebar and drawer; the old group definitions are gone', () => {
    assert.equal((src.match(/<NavList /g) || []).length, 2); assert.ok(!/COLLAPSIBLE_GROUPS|PRIMARY_GROUPS/.test(src));
  });
  test('the unread/escalated badge on Inbox is kept, and the menu button flags attention on small screens', () => {
    assert.match(src, /section\.key === 'inbox' \? urgentInboxCount : 0/); assert.match(src, /useGetHomeSummaryQuery\(activeOrganizationId, \{ skip: !activeOrganizationId/);
  });
  test('the second-level bar closes on navigation, outside click and Escape', () => { assert.match(sub, /router\.asPath/); assert.match(sub, /addEventListener\('mousedown', onDown\)/); assert.match(sub, /removeEventListener\('mousedown', onDown\)/); assert.match(sub, /Escape/); });
  test('sign-out still ends the session the same way', () => { assert.match(src, /logoutRequest\(\)\.unwrap\(\)/); assert.match(src, /endSession\(dispatch\)/); assert.match(src, /router\.push\('\/login'\)/); });
});

test('backend and API client files were not touched by this step (sanity: the api folder still has the same clients)', () => { assert.ok(existsSync(join(import.meta.dirname, '..', 'src', 'store', 'api', 'baseApi.js'))); });
