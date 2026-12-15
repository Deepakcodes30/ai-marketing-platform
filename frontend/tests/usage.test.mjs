import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const u = await import('../src/utils/usage.js');
const { OBSERVED_PAGES, WORKFLOWS } = await import('../src/constants/observedPages.js');
const { NAV_SECTIONS, locate } = await import('../src/constants/navigation.js');
const { LEGACY_ROUTES } = await import('../src/constants/legacyRoutes.js');
const SRC = join(import.meta.dirname, '..', 'src');
const read = (p) => readFileSync(join(SRC, p), 'utf8');

describe('what is recorded', () => {
  test('routes are patterns without query or hash; public pages and malformed names are not recorded', () => {
    assert.deepEqual(u.sanitizeEvent({ kind: 'route', name: '/ads/campaigns?token=abc#x' }), { kind: 'route', name: '/ads/campaigns', status: null });
    assert.deepEqual(u.sanitizeEvent({ kind: 'route', name: '/personas/[id]' }), { kind: 'route', name: '/personas/[id]', status: null });
    for (const n of ['/login', '/signup', '/', 'no-slash', '/has space', `/${'a'.repeat(130)}`, '']) assert.equal(u.sanitizeEvent({ kind: 'route', name: n }), null, n);
  });
  test('actions are endpoint names with ok or error; auth and the recorder itself are never recorded', () => {
    assert.deepEqual(u.sanitizeEvent({ kind: 'action', name: 'approveCampaignDraft', status: 'error' }), { kind: 'action', name: 'approveCampaignDraft', status: 'error' });
    assert.equal(u.sanitizeEvent({ kind: 'action', name: 'approveCampaignDraft', status: 'weird' }).status, null);
    for (const n of ['recordUsage', 'getUsageSummary', 'login', 'refreshToken', 'logout', 'bad name', '1x']) assert.equal(u.sanitizeEvent({ kind: 'action', name: n, status: 'ok' }), null, n);
    for (const bad of [null, undefined, 5, 'x', {}, { kind: 'other', name: '/x' }]) assert.equal(u.sanitizeEvent(bad), null);
  });
  test('only finished mutations and failed requests become events', () => {
    const act = (type, meta) => ({ type, meta });
    assert.deepEqual(u.eventFromApiAction(act('api/executeMutation/fulfilled', { arg: { endpointName: 'generateHooks' } })), { kind: 'action', name: 'generateHooks', status: 'ok' });
    assert.deepEqual(u.eventFromApiAction(act('api/executeMutation/rejected', { arg: { endpointName: 'generateHooks' } })).status, 'error');
    assert.deepEqual(u.eventFromApiAction(act('api/executeQuery/rejected', { arg: { endpointName: 'getHooks' } })), { kind: 'action', name: 'getHooks', status: 'error' });
    for (const a of [act('api/executeQuery/fulfilled', { arg: { endpointName: 'getHooks' } }), act('api/executeQuery/pending', { arg: { endpointName: 'getHooks' } }), act('api/executeQuery/rejected', { arg: { endpointName: 'getHooks' }, condition: true }), act('api/executeQuery/rejected', { arg: { endpointName: 'x' }, aborted: true }), act('other/fulfilled', {}), null, {}]) assert.equal(u.eventFromApiAction(a), null);
  });
});

describe('the queue', () => {
  test('events go out in batches for the right workspace; one failure keeps them, repeated failure drops them', async () => {
    const sent = []; let fail = false;
    const r = u.createRecorder({ send: async (org, ev) => { if (fail) throw new Error('x'); sent.push([org, ev]); }, batch: 2, maxFailures: 2 });
    r.add({ kind: 'route', name: '/a' }, 1); r.add({ kind: 'route', name: '/b' }, 1); r.add({ kind: 'route', name: '/c' }, 2);
    assert.equal(await r.flush(1), 2); assert.deepEqual(sent[0], [1, [{ kind: 'route', name: '/a', status: null }, { kind: 'route', name: '/b', status: null }]]); assert.equal(r.size(), 1);
    fail = true; r.add({ kind: 'route', name: '/d' }, 1); assert.equal(await r.flush(1), 0); assert.equal(r.size(), 2); assert.equal(await r.flush(1), 0); assert.equal(r.size(), 1);
  });
  test('an event recorded before the workspace was known is sent for the workspace that is active when it flushes', async () => {
    const sent = []; const r = u.createRecorder({ send: async (org, ev) => sent.push([org, ev.length]) });
    r.add({ kind: 'route', name: '/campaign-planner' }, null); assert.equal(await r.flush(null), 0); assert.equal(await r.flush(7), 1); assert.deepEqual(sent, [[7, 1]]);
  });
  test('it is capped and can be cleared (sign-out)', () => {
    const r = u.createRecorder({ send: async () => {}, max: 3 }); for (let i = 0; i < 10; i += 1) r.add({ kind: 'route', name: `/p${i}` }); assert.equal(r.size(), 3); r.clear(); assert.equal(r.size(), 0);
    assert.equal(r.add({ kind: 'route', name: '/login' }), false);
  });
});

describe('reading the summary', () => {
  const summary = { days: 30, items: [{ kind: 'route', name: '/hooks', total: 5, errors: 0, people: 2, lastAt: '2026-10-05T10:00:00Z' }, { kind: 'route', name: '/ads/campaigns', total: 9, errors: 0, people: 3, lastAt: '2026-10-08T10:00:00Z' }, { kind: 'action', name: 'generateCampaignPlan', total: 6, errors: 1, people: 2, lastAt: '2026-10-08' }, { kind: 'action', name: 'generateCampaignDraft', total: 4, errors: 0, people: 2, lastAt: '2026-10-08' }, { kind: 'action', name: 'approveCampaignDraft', total: 3, errors: 2, people: 2, lastAt: '2026-10-08' }] };
  test('every watched page has a row; visited first; a page with no visits says so without calling it unused', () => {
    const p = u.pageUsage(summary); assert.equal(p.rows.length, OBSERVED_PAGES.length); assert.equal(p.rows[0].route, '/hooks'); assert.match(p.rows[0].note, /5 visits by 2 people/);
    const quiet = p.rows.find((r) => r.route === '/captions'); assert.equal(quiet.visits, 0); assert.match(quiet.note, /No visits in the last 30 days/); assert.ok(!/unused/i.test(quiet.note));
    assert.equal(p.visited, 1); assert.equal(u.pageUsage(null), null);
  });
  test('workflows follow start page to finish; failures are counted separately', () => {
    const [content, campaign] = u.workflowUsage(summary);
    assert.equal(campaign.started, 9); assert.deepEqual(campaign.steps.map((s) => [s.done, s.errors]), [[5, 1], [4, 0], [1, 2]]); assert.equal(campaign.finished, 1);
    assert.equal(content.started, 0);
  });
  test('failing actions are listed worst first', () => { assert.deepEqual(u.failingActions(summary).map((a) => a.name), ['approveCampaignDraft', 'generateCampaignPlan']); });
});

describe('the watch list matches the product', () => {
  test('every watched page still exists in the navigation or is a redirected old address; none is hidden or removed by this step', () => {
    const redirected = new Set(LEGACY_ROUTES.filter((r) => r.redirect).map((r) => r.from));
    for (const p of OBSERVED_PAGES) assert.ok(locate(p.route) || redirected.has(p.route), `${p.route} is reachable`);
  });
  test('the plan\'s deprecation candidates are all watched', () => {
    for (const r of ['/hooks', '/captions', '/scripts', '/ad-copy', '/campaign-planner', '/campaign-builder', '/business-brain', '/content-dna', '/creative-dna', '/learning', '/health-score', '/weekly-reports', '/marketing-audit', '/marketing-strategy', '/content-strategy', '/google-intelligence', '/google-creative-intelligence', '/creative-intelligence']) assert.ok(OBSERVED_PAGES.some((p) => p.route === r), r);
  });
  test('workflow actions are real endpoint names', () => {
    const apis = ['hookApi', 'captionApi', 'scriptApi', 'carouselApi', 'videoApi', 'socialPostApi', 'campaignPlannerApi', 'googleCampaignPlannerApi', 'campaignBuilderApi'].map((f) => read(`store/api/${f}.js`)).join('\n');
    for (const w of WORKFLOWS) for (const s of w.steps) for (const a of s.actions) assert.match(apis, new RegExp(`${a}: builder\\.mutation`), a);
  });
});

describe('wiring', () => {
  test('the middleware and tracker are mounted once, fail safe, and stop at sign-out', () => {
    assert.match(read('store/api/usageApi.js'), /keepalive: true/); assert.match(read('store/usageMiddleware.js'), /baseApi\.reducerPath/); assert.match(read('store/store.js'), /concat\(workspaceCacheGuard, baseApi\.middleware, usageMiddleware, creditsMiddleware\)/); assert.match(read('pages/_app.js'), /<UsageTracker \/>/);
    const m = read('store/usageMiddleware.js'); assert.match(m, /catch \(err\)/); assert.match(m, /'auth\/logout'/); assert.ok(!/await|\.then\(/.test(m.replace(/send:.*unwrap\(\),?/, '')), 'never waits for the network inside the dispatch');
    const t = read('components/common/UsageTracker.js'); assert.match(t, /router\.pathname/); assert.ok(!/asPath|location\.search|router\.query/.test(t), 'never reads the query');
  });
  test('Page usage is a Settings tab next to Billing, owners and admins only, and shows evidence without any delete or hide control', () => {
    const s = NAV_SECTIONS.find((x) => x.key === 'settings'); const item = s.items.find((i) => i.href === '/settings/usage'); assert.ok(item && !item.more);
    const p = read('pages/settings/usage.js'); assert.match(p, /status === 403/); assert.match(p, /Nothing is removed automatically/); assert.ok(!/Mutation|delete|remove\(/i.test(p.replace(/Nothing is removed automatically|removing anything/g, '')));
  });
});
