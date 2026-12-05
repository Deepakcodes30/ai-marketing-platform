import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const u = await import('../src/utils/strategy.js');
const nav = await import('../src/constants/navigation.js');
const { legacyRoute } = await import('../src/constants/legacyRoutes.js');
const SRC = join(import.meta.dirname, '..', 'src');
const read = (p) => readFileSync(join(SRC, p), 'utf8');
const walk = (d) => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : p.endsWith('.js') ? [p] : []; });

const version = (over = {}) => ({ id: 1, version: 1, section: 'marketing', origin: 'generated', goal: 'Grow repeat orders', marketing: { positioning: 'x' }, content: null, marketingVersion: 1, contentVersion: null, marketingAt: '2026-05-02T10:00:00Z', contentAt: null, createdAt: '2026-05-02T10:00:00Z', ...over });

describe('what each section says about itself', () => {
  test('no strategy: both sections are empty (also for odd data)', () => {
    for (const bad of [undefined, null, {}]) assert.deepEqual(u.sectionStates(bad), { marketing: { state: 'empty' }, content: { state: 'empty' } });
  });
  test('a section is set when it exists, with its own number, date and (for marketing) its goal', () => {
    const s = u.sectionStates(version({ content: { frequency: 'x' }, contentVersion: 3, contentAt: '2026-06-09T10:00:00Z', marketingVersion: 2 }));
    assert.equal(s.marketing.state, 'set'); assert.equal(s.marketing.version, 2); assert.equal(s.marketing.goal, 'Grow repeat orders'); assert.match(s.marketing.made, /May 2, 2026/);
    assert.equal(s.content.state, 'set'); assert.equal(s.content.version, 3); assert.match(s.content.made, /Jun 9, 2026/);
  });
  test('marketing only: the content section is not made yet', () => { assert.equal(u.sectionStates(version()).content.state, 'empty'); });
});

describe('the headline and the history', () => {
  test('no versions, one version with a missing section, and a complete one', () => {
    assert.equal(u.strategyHeadline({ versions: [] }), 'No strategy yet.'); assert.equal(u.strategyHeadline(null), 'No strategy yet.');
    const v = version(); assert.match(u.strategyHeadline({ current: v, versions: [v] }), /^Version 1, saved May 2, 2026\. Not made yet: content strategy\.$/);
    const full = version({ version: 2, section: 'content', content: { frequency: 'x' }, contentVersion: 1, contentAt: '2026-06-09T10:00:00Z', createdAt: '2026-06-09T10:00:00Z' });
    assert.equal(u.strategyHeadline({ current: full, versions: [full, v] }), 'Version 2, saved Jun 9, 2026.');
  });
  test('a version line says which section was made, for which goal, and when', () => {
    assert.deepEqual(u.describeVersion(version()), { title: 'Version 1', line: 'Marketing strategy made for: Grow repeat orders', date: 'May 2, 2026', imported: false });
    assert.equal(u.describeVersion(version({ section: 'content', version: 2 })).line, 'Content strategy made');
    assert.equal(u.describeVersion(version({ origin: 'migrated' })).imported, true);
  });
  test('only the newest version can be removed', () => {
    assert.equal(u.removableVersionId([{ id: 9 }, { id: 4 }]), 9); assert.equal(u.removableVersionId([]), null); assert.equal(u.removableVersionId(undefined), null);
  });
});

describe('turning a KPI into a tracked goal (moved here unchanged from the old page)', () => {
  test('metric guesses', () => { assert.equal(u.guessMetric('Monthly revenue'), 'revenue'); assert.equal(u.guessMetric('New leads'), 'leads'); assert.equal(u.guessMetric('ROAS'), 'roas'); assert.equal(u.guessMetric('something else'), 'revenue'); assert.equal(u.guessMetric(null), 'revenue'); });
  test('target guesses understand lakh, crore, k and plain numbers', () => {
    assert.equal(u.guessTargetValue('₹50 lakh by month 6'), 5000000); assert.equal(u.guessTargetValue('2 crore'), 20000000); assert.equal(u.guessTargetValue('10k followers'), 10000);
    assert.equal(u.guessTargetValue('3.5x'), 3.5); assert.equal(u.guessTargetValue('1,200'), 1200); assert.equal(u.guessTargetValue('no number'), ''); assert.equal(u.guessTargetValue(''), '');
  });
});

describe('the client calls the routes the backend has', () => {
  const api = read('store/api/strategyApi.js');
  const routes = readFileSync(join(import.meta.dirname, '..', '..', 'backend', 'src', 'routes', 'strategy.routes.js'), 'utf8');
  test('each URL has a matching route', () => {
    for (const [client, server] of [['/strategy`', "'/:organizationId/strategy'"], ['/strategy/marketing/generate', '/strategy/marketing/generate'], ['/strategy/content/generate', '/strategy/content/generate'], ['/strategy/versions/${versionId}', '/strategy/versions/:versionId']]) {
      assert.ok(api.includes(client), client); assert.ok(routes.includes(server), server);
    }
  });
  test('saving a strategy refreshes everything that reads it (setup list, Home, the AI CMO, the Brain history)', () => {
    for (const tag of ['Strategy', 'BrandSetup', 'HomeSummary', 'CmoPlan', 'BusinessBrainVersions']) assert.match(api, new RegExp(`'${tag}'`));
  });
  test('the two old clients and their tags are gone', () => {
    for (const f of walk(SRC)) { const t = readFileSync(f, 'utf8'); assert.doesNotMatch(t, /marketingStrategyApi|contentStrategyApi|useGetMarketingStrategiesQuery|useGetContentStrategiesQuery/, f); }
    assert.doesNotMatch(read('store/api/baseApi.js'), /'MarketingStrategy'|'ContentStrategy'/);
  });
});

describe('the Strategy page', () => {
  const page = read('pages/strategy/index.js');
  test('is guarded, scoped to the active business, and has a local error state with retry', () => {
    assert.match(page, /useAuthGuard/); assert.match(page, /useWorkspaceGuard/); assert.match(page, /skip: !organizationId/); assert.match(page, /<ErrorState error=\{[^}]*\} onRetry/);
  });
  test('offers both sections, the goal form, the history and removing the newest version', () => {
    for (const q of ['useGenerateMarketingStrategyMutation', 'useGenerateContentStrategyMutation', 'useRemoveStrategyVersionMutation', 'useGetStrategyQuery']) assert.match(page, new RegExp(q));
    assert.match(page, /Saved versions/); assert.match(page, /v\.id === newestId/); assert.match(page, /id="goal"/); assert.match(page, /<PageHeader title="Marketing and content strategy"/);
  });
  test('old versions are shown read-only (no "Track this goal" there)', () => { assert.match(page, /trackable=\{false\}/); assert.match(read('components/strategy/MarketingStrategyView.js'), /trackable &&/); });
  test('no hard-coded claim about what is or is not connected remains in the strategy screens', () => {
    for (const f of ['pages/strategy/index.js', 'components/strategy/MarketingStrategyView.js', 'components/strategy/ContentStrategyView.js']) assert.doesNotMatch(read(f), /no ad account|no social accounts|are connected yet|is connected yet/i, f);
  });
});

describe('where Strategy lives and what happened to the old addresses', () => {
  test('Strategy is a Home tab; the old two pages are not in the navigation', () => {
    const home = nav.NAV_SECTIONS.find((s) => s.key === 'home');
    const tab = home.items.find((i) => i.href === '/strategy'); assert.ok(tab && !tab.more);
    const all = nav.NAV_SECTIONS.flatMap((s) => s.items.map((i) => i.href));
    assert.ok(!all.includes('/marketing-strategy') && !all.includes('/content-strategy'));
    assert.equal(nav.sectionForPath('/strategy').key, 'home');
  });
  test('both old addresses redirect to Strategy and are recorded as legacy routes', () => {
    for (const r of ['/marketing-strategy', '/content-strategy']) {
      assert.equal(legacyRoute(r).to, '/strategy'); assert.equal(legacyRoute(r).redirect, true);
      assert.match(read(`pages${r}/index.js`), new RegExp(`<LegacyRedirect from="${r}" />`));
    }
  });
  test('Strategy is on Home only: Content has no strategy page, and its old address sends people to Home', () => {
    const content = nav.NAV_SECTIONS.find((s) => s.key === 'content');
    assert.ok(!content.items.some((i) => /strategy|voice/i.test(i.label) || i.href === '/content/strategy' || i.href === '/brand-voice'));
    assert.equal(legacyRoute('/content/strategy').to, '/strategy'); assert.equal(legacyRoute('/content/strategy').redirect, true);
    assert.match(read('pages/content/strategy.js'), /<LegacyRedirect from="\/content\/strategy" \/>/);
    assert.equal(nav.sectionForPath('/strategy').key, 'home');
  });
  test('the Home tab and the page itself are called Marketing and content strategy', () => {
    assert.equal(nav.NAV_SECTIONS.find((s) => s.key === 'home').items.find((i) => i.href === '/strategy').label, 'Marketing & content strategy');
    assert.match(read('pages/strategy/index.js'), /title="Marketing and content strategy"/);
  });
});

describe('the main audience (primary persona)', () => {
  test('the list marks it, and the detail page can set and clear it', () => {
    assert.match(read('components/settings/panels/PersonasPanel.js'), /persona\.isPrimary/); assert.match(read('components/settings/panels/PersonasPanel.js'), /Main audience/);
    const detail = read('pages/personas/[id].js');
    assert.match(detail, /isPrimary: !persona\.isPrimary/); assert.match(detail, /Make this my main audience/); assert.match(detail, /Stop using as main audience/);
  });
  test('setting it is never the primary page action (that stays free for the main job) and refreshes the Brain history', () => {
    assert.doesNotMatch(read('pages/personas/[id].js'), /primary=\{\{/);
    assert.match(read('store/api/personaApi.js'), /updatePersona[\s\S]*?'BusinessBrainVersions'/);
  });
});
