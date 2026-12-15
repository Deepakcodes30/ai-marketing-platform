import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const { LEGACY_ROUTES, legacyRoute } = await import('../src/constants/legacyRoutes.js');
const u = await import('../src/utils/legacyRoutes.js');
const { NAV_SECTIONS, locate } = await import('../src/constants/navigation.js');
const SRC = join(import.meta.dirname, '..', 'src');
const read = (p) => readFileSync(join(SRC, p), 'utf8');
const pageFile = (route) => ['index.js', ''].map((x) => join(SRC, 'pages', route, x)).concat(join(SRC, 'pages', `${route}.js`)).find((f) => existsSync(f) && statSync(f).isFile());

describe('query strings and sections survive a redirect', () => {
  test('the old query is kept; the target\'s own parameters win', () => {
    assert.equal(u.withQuery('/analytics/experiments', { status: 'running', page: '2' }), '/analytics/experiments?status=running&page=2');
    assert.equal(u.withQuery('/ads?create=campaign', { create: 'x', platform: 'google' }), '/ads?create=campaign&platform=google');
    assert.equal(u.withQuery('/x', { tag: ['a', 'b'], none: undefined }), '/x?tag=a&tag=b');
    assert.equal(u.withQuery('/x', {}), '/x'); assert.equal(u.withQuery('/x', null), '/x');
  });
  test('the #section is kept unless the target names its own', () => {
    assert.equal(u.withQuery('/analytics/reports', { a: '1' }, '#latest'), '/analytics/reports?a=1#latest');
    assert.equal(u.withQuery('/analytics#health', {}, '#other'), '/analytics#health');
  });
  test('only redirected addresses have a redirect target', () => {
    assert.equal(u.redirectTarget('/experiments', { id: '7' }, ''), '/analytics/experiments?id=7'); assert.equal(u.redirectTarget('/ads/experiments', { id: '7' }, ''), '/analytics/experiments?id=7');
    assert.equal(u.redirectTarget('/weekly-reports', {}, '#r3'), '/analytics/reports#r3');
    assert.equal(u.redirectTarget('/campaign-planner', {}, ''), '/ads/campaigns?view=plans'); assert.equal(u.redirectTarget('/dashboard', {}, ''), null); assert.equal(u.redirectTarget('/nope', {}, ''), null);
  });
  test('/ads?create=campaign opens the guided flow with everything else kept', () => {
    assert.equal(u.createIntentTarget({ create: 'campaign' }), '/ads/campaigns?view=drafts');
    assert.equal(u.createIntentTarget({ create: 'campaign', platform: 'google' }), '/ads/campaigns?view=drafts&platform=google');
    assert.equal(u.createIntentTarget({ create: 'other' }), null); assert.equal(u.createIntentTarget({}), null); assert.equal(u.createIntentTarget(undefined), null);
  });
});

describe('usage of old addresses', () => {
  const mem = () => { const d = {}; return { getItem: (k) => (k in d ? d[k] : null), setItem: (k, v) => { d[k] = v; } }; };
  test('counts per address and remembers the last visit', () => {
    const s = mem(); u.recordLegacyHit('/experiments', s); const r = u.recordLegacyHit('/experiments', s); u.recordLegacyHit('/weekly-reports', s);
    assert.equal(r.count, 2); const all = u.legacyHits(s); assert.equal(all['/experiments'].count, 2); assert.equal(all['/weekly-reports'].count, 1); assert.ok(all['/experiments'].last);
  });
  test('never throws when storage is blocked or corrupt', () => {
    const bad = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
    assert.equal(u.recordLegacyHit('/x', bad), null); assert.deepEqual(u.legacyHits(bad), {});
    const junk = { getItem: () => '{nope', setItem() {} }; assert.equal(u.recordLegacyHit('/x', junk), null);
  });
});

describe('every old address is still accounted for', () => {
  test('every entry has a page file, so no bookmark ends in a 404', () => {
    for (const r of LEGACY_ROUTES) assert.ok(pageFile(r.from), `${r.from} has a page`);
  });
  test('a redirected address is a thin redirect page, has a destination that exists, and is no longer in the navigation', () => {
    for (const r of LEGACY_ROUTES.filter((x) => x.redirect)) {
      assert.match(readFileSync(pageFile(r.from), 'utf8'), new RegExp(`<LegacyRedirect from="${r.from}" />`), r.from);
      assert.ok(!NAV_SECTIONS.some((sec) => sec.items.some((i) => i.href === r.from)), `${r.from} must not be a navigation item`);
      const dest = r.to.split(/[?#]/)[0]; assert.ok(pageFile(dest), `${dest} exists`);
      assert.ok(locate(dest), `${dest} is in the navigation`);
    }
  });
  test('an address that is not redirected says why, stays in the navigation, and points at the new place', () => {
    for (const r of LEGACY_ROUTES.filter((x) => !x.redirect)) { assert.ok(r.reason && r.reason.length > 15, `${r.from} has a reason`); assert.ok(locate(r.from), `${r.from} is still reachable from the navigation`); assert.ok(r.use, r.from); }
  });
  test('no navigation item points at a redirected address', () => {
    const hrefs = NAV_SECTIONS.flatMap((s) => s.items.map((i) => i.href));
    for (const r of LEGACY_ROUTES.filter((x) => x.redirect)) assert.ok(!hrefs.includes(r.from), r.from);
  });
  test('no screen links to a redirected address (links go straight to the new place)', () => {
    const walk = (d) => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : p.endsWith('.js') ? [p] : []; });
    for (const f of walk(SRC)) {
      if (f.includes('/constants/observedPages.js') || f.includes('/constants/legacyRoutes.js') || f.includes('/constants/navigation.js') || readFileSync(f, 'utf8').includes('<LegacyRedirect from=')) continue;
      const t = readFileSync(f, 'utf8').split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n');
      for (const r of LEGACY_ROUTES.filter((x) => x.redirect)) assert.ok(!new RegExp(`['"\`]${r.from}[?#'"\`]`).test(t), `${f} links to ${r.from}`);
    }
  });
  test('legacyRoute finds entries and nothing else', () => { assert.equal(legacyRoute('/experiments').to, '/analytics/experiments'); assert.equal(legacyRoute('/ads'), null); });
});

describe('the new workflow entry points', () => {
  test('Ads forwards ?create=campaign after the router is ready, and shows no flash of the overview', () => {
    const t = read('pages/ads/index.js'); assert.match(t, /router\.isReady \? createIntentTarget\(router\.query\)/); assert.match(t, /router\.replace\(createTarget\)/); assert.match(t, /data-create-forward/);
  });
  test('the old planner address opens the saved plans inside Campaigns, and that view still offers the guided flow and deletes plans', () => {
    assert.match(read('pages/campaign-planner/index.js'), /<LegacyRedirect from="\/campaign-planner"/);
    const t = read('components/ads/panels/CampaignPlannerPanel.js'); assert.match(t, /href="\/ads\?create=campaign"/); assert.match(t, /useDeleteCampaignPlanMutation/);
  });
  test('the redirect component records usage, waits for the router, and always shows a link', () => {
    const t = read('components/common/LegacyRedirect.js'); assert.match(t, /router\.isReady/); assert.match(t, /recordLegacyHit\(from\)/); assert.match(t, /router\.replace\(/); assert.match(t, /Go now/);
  });
});
