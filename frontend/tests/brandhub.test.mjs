import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const b = await import('../src/utils/brandHub.js');
const nav = await import('../src/constants/navigation.js');
const { LEGACY_ROUTES } = await import('../src/constants/legacyRoutes.js');
const SRC = join(import.meta.dirname, '..', 'src');
const read = (p) => readFileSync(join(SRC, p), 'utf8');

const SETUP = [
  { key: 'brandProfile', complete: true }, { key: 'brandVoice', complete: false }, { key: 'products', complete: true, count: 3 }, { key: 'personas', complete: true, count: 1 },
  { key: 'customerLanguage', complete: false }, { key: 'competitors', complete: false, count: 0 },
];
const PROFILE = { name: 'Acme Bags', website: 'https://www.acme.com/shop', logoUrl: '/l.png', brandColors: ['#111111', '#eeeeee'], headingFont: 'Inter' };
const rows = (hub) => Object.fromEntries(hub.groups.flatMap((g) => g.rows).map((r) => [r.key, r]));

describe('helpers', () => {
  test('host strips protocol, www and path; tolerates bare domains and junk', () => { assert.equal(b.host('https://www.acme.com/shop'), 'acme.com'); assert.equal(b.host('acme.com/x'), 'acme.com'); assert.equal(b.host(''), ''); assert.equal(b.host(null), ''); });
  test('assetsDetail lists only what exists', () => {
    assert.deepEqual(b.assetsDetail(PROFILE), ['Logo', '2 colors', 'Fonts']); assert.deepEqual(b.assetsDetail({ brandColors: ['#fff'], visualStyle: 'Bold' }), ['1 color', 'Visual style']); assert.deepEqual(b.assetsDetail({}), []); assert.deepEqual(b.assetsDetail(null), []);
    assert.deepEqual(b.assetsDetail({ brandColors: [{ hex: '#fff' }, { hex: '' }, null] }), ['1 color']);
  });
});

describe('buildHub with everything loaded', () => {
  const hub = b.buildHub({ setup: SETUP, profile: PROFILE });
  const r = rows(hub);
  test('four groups in a sensible order; the Business Brain is not one of them', () => {
    assert.deepEqual(hub.groups.map((g) => g.title), ['Your business', 'Your brand', 'Your audience', 'Your market']);
    assert.deepEqual(Object.keys(r), ['info', 'website', 'products', 'voice', 'assets', 'personas', 'language', 'competitors']);
  });
  test('each row goes to the existing page that edits it', () => {
    assert.deepEqual(Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v.href])), { info: '/settings?view=brand', website: '/settings?view=brand', products: '/settings?view=products', voice: '/settings?view=voice', assets: '/settings?view=brand', personas: '/settings?view=personas', language: '/settings?view=language', competitors: '/settings?view=competitors' });
  });
  test('set rows say what is there; empty rows say what to add', () => {
    assert.deepEqual([r.info.state, r.info.detail], ['set', 'Acme Bags']); assert.deepEqual([r.website.state, r.website.detail], ['set', 'acme.com']); assert.deepEqual([r.products.state, r.products.detail], ['set', '3 products']); assert.deepEqual([r.personas.state, r.personas.detail], ['set', '1 persona']);
    assert.equal(r.assets.detail, 'Logo, 2 colors, Fonts'); assert.deepEqual([r.voice.state, r.voice.action], ['empty', 'Set']); assert.deepEqual([r.language.state, r.competitors.state], ['empty', 'empty']);
  });
  test('there is no Business Brain row: what the AI knows is not shown to people', () => {
    assert.equal(r.brain, undefined); assert.ok(!hub.groups.some((g) => g.key === 'knowledge')); assert.ok(!JSON.stringify(hub).includes('brain'));
  });
  test('progress counts the 8 setup rows', () => { assert.deepEqual(hub.progress, { done: 5, total: 8 }); });
});

describe('unknown is never reported as empty or set', () => {
  test('nothing loaded: every row unknown, no progress claim', () => {
    const hub = b.buildHub({ setup: null, profile: undefined }); for (const r of hub.groups.flatMap((g) => g.rows)) assert.equal(r.state, 'unknown', r.key); assert.equal(hub.progress, null);
  });
  test('profile missing only: profile-based rows unknown, setup-based rows known, still no progress', () => {
    const hub = b.buildHub({ setup: SETUP, profile: undefined }); const r = rows(hub);
    assert.equal(r.website.state, 'unknown'); assert.equal(r.assets.state, 'unknown'); assert.equal(r.products.state, 'set'); assert.equal(hub.progress, null);
  });
  test('setup missing only: its rows unknown; website and assets still shown from the profile', () => {
    const r = rows(b.buildHub({ setup: null, profile: PROFILE })); assert.equal(r.products.state, 'unknown'); assert.equal(r.voice.state, 'unknown'); assert.equal(r.website.state, 'set'); assert.equal(r.info.state, 'set');
  });
});

describe('empty business', () => {
  const hub = b.buildHub({ setup: SETUP.map((i) => ({ ...i, complete: false, count: 0 })), profile: null }); const r = rows(hub);
  test('everything is empty with a first step; progress 0 of 8', () => {
    assert.deepEqual(hub.progress, { done: 0, total: 8 }); for (const k of ['info', 'website', 'products', 'voice', 'assets', 'personas', 'language', 'competitors']) { assert.equal(r[k].state, 'empty', k); assert.ok(r[k].action, k); }
    assert.equal(r.website.action, 'Import');
  });
  test('a profile that exists but has no website says to import it', () => { assert.equal(rows(b.buildHub({ setup: SETUP, profile: { name: 'X' } })).website.state, 'empty'); });
});

describe('progressLine', () => {
  test('null until known; all done; partial', () => { assert.equal(b.progressLine(null), null); assert.match(b.progressLine({ done: 8, total: 8 }), /Everything is set up/); assert.match(b.progressLine({ done: 3, total: 8 }), /^3 of 8 set up/); });
});

describe('navigation', () => {
  const settings = nav.NAV_SECTIONS.find((s) => s.key === 'settings');
  test('Settings opens on Brand & Business; Your profile is listed just before it, and Brand & Business is a real page of the section', () => { assert.equal(settings.href, '/settings'); assert.equal(settings.items[0].label, 'Your profile'); assert.equal(settings.items[1].href, '/settings'); assert.equal(settings.items[1].label, 'Brand & Business'); assert.equal(nav.sectionForPath('/settings').key, 'settings'); });
  test('the rest of Settings still opens: Brand profile, Personas, Competitors, Customer Language and Social accounts are views of their tab', () => {
    const moved = { '/brand': '/settings', '/products': '/settings', '/brand-voice': '/settings', '/personas': '/settings', '/competitors': '/settings', '/customer-language': '/settings', '/social-accounts': '/settings/accounts' };
    for (const [h, tab] of Object.entries(moved)) { const r = LEGACY_ROUTES.find((x) => x.redirect && x.from === h); assert.ok(r && r.to.startsWith(tab + '?view='), h); assert.ok(settings.items.some((i) => i.href === tab), tab); assert.ok(!settings.items.some((i) => i.href === h), `${h} is a view, not a place of its own`); }
    // the Business Brain is not shown: its old address opens Brand & Business itself, not a view of it
    assert.equal(LEGACY_ROUTES.find((x) => x.from === '/business-brain').to, '/settings'); assert.equal(LEGACY_ROUTES.find((x) => x.from === '/brand-voice').to, '/settings?view=voice');
    assert.ok(!settings.items.some((i) => i.href === '/workspace') && settings.items.find((i) => i.href === '/settings/workspace').also.includes('/workspace'), 'businesses are listed and switched on the Workspace tab');
    assert.deepEqual(settings.items.filter((i) => !i.more).map((i) => i.label), ['Your profile', 'Brand & Business', 'Connected accounts', 'Workspace', 'Billing', 'Page usage']);
  });
  test('Business Brain, Personas, Customer Language and Competitors are not tabs or sidebar rows (the Business Brain has no view at all)', () => {
    for (const h of ['/business-brain', '/personas', '/customer-language', '/competitors']) assert.ok(!settings.items.some((i) => i.href === h), h);
    assert.deepEqual(nav.PRIMARY_SECTION_KEYS, ['home', 'content', 'ads', 'inbox', 'analytics']);
  });
});

describe('the page', () => {
  const page = read('pages/settings.js');
  test('reads three existing queries scoped to the active organization; no mutations, no stored state', () => {
    for (const q of ['useGetBrandSetupStatusQuery', 'useGetBrandProfileQuery']) assert.match(page, new RegExp(q)); assert.doesNotMatch(page, /BusinessBrain/);
    assert.doesNotMatch(page, /Mutation|useState|localStorage/); assert.match(page, /skip: !organizationId/); assert.match(page, /useAuthGuard/); assert.match(page, /useWorkspaceGuard/);
  });
  test('a failing source shows a retry and does not blank the page', () => { assert.match(page, /refetch\(\)/); assert.match(page, /Some of this could not be loaded/); assert.doesNotMatch(page, /if \(.*isError.*\) return/); });
  test('the existing editor pages are untouched', () => {
    assert.match(read('components/settings/panels/BrandProfilePanel.js'), /WebsiteImportPanel|useUpsertBrandProfile|useUpdateBrandProfile|useSaveBrandProfile|Mutation/); assert.match(read('components/settings/panels/BrandVoicePanel.js'), /useUpsertBrandVoiceMutation/);
    for (const p of ['PersonasPanel', 'CompetitorsPanel', 'CustomerLanguagePanel', 'ProductsPanel', 'BrandVoicePanel']) assert.ok(read(`components/settings/panels/${p}.js`).length > 500, p); assert.match(read('pages/brand-voice/index.js'), /LegacyRedirect from="\/brand-voice"/);
  });
});
