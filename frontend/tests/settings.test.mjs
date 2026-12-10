import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const s = await import('../src/utils/settingsHub.js');
const { NAV_SECTIONS, subNavFor } = await import('../src/constants/navigation.js');
const { legacyRoute } = await import('../src/constants/legacyRoutes.js');
const legacyTo = (from) => legacyRoute(from)?.to;
const SRC = join(import.meta.dirname, '..', 'src');
const read = (p) => readFileSync(join(SRC, p), 'utf8');
const settings = NAV_SECTIONS.find((x) => x.key === 'settings');

describe('connected accounts', () => {
  const row = (rows, k) => rows.find((r) => r.key === k);
  test('Meta, Google and each social account get a row with a state and an action', () => {
    const rows = s.accountsOverview({ meta: [{ status: 'connected' }], google: [{ status: 'revoked' }], social: [{ id: 1, platform: 'instagram', accountName: 'acme', status: 'connected' }, { id: 2, platform: 'linkedin', accountName: 'Acme Ltd', status: 'expired' }, { id: 3, platform: 'tiktok', accountName: 'a', status: 'paused' }] });
    assert.equal(row(rows, 'meta').state, 'connected'); assert.equal(row(rows, 'meta').action, 'Manage');
    assert.equal(row(rows, 'google').state, 'reconnect'); assert.equal(row(rows, 'google').action, 'Reconnect');
    assert.equal(row(rows, 'social:1').label, 'Instagram'); assert.equal(row(rows, 'social:2').state, 'reconnect'); assert.equal(row(rows, 'social:3').state, 'paused');
    assert.equal(s.needsReconnect(rows), 2);
  });
  test('nothing connected offers Connect; unknown data is not shown as a failure', () => {
    const rows = s.accountsOverview({ meta: [], google: [], social: [] });
    assert.deepEqual(rows.map((r) => r.action), ['Connect', 'Connect', 'Connect']);
    const unk = s.accountsOverview({ meta: null, google: null, social: null });
    assert.ok(unk.every((r) => r.state === 'unknown')); assert.equal(s.needsReconnect(unk), 0);
  });
  test('rows open the pages that already connect things', () => {
    const rows = s.accountsOverview({ meta: [], google: [], social: [{ id: 1, platform: 'x', status: 'connected' }] });
    assert.deepEqual(rows.map((r) => r.href), [legacyTo('/meta-ads'), legacyTo('/google-ads'), legacyTo('/social-accounts')]);
  });
});

describe('workspace', () => {
  test('business, role and plan come from the organization and its plan', () => {
    const w = s.workspaceOverview({ name: 'Acme', industry: 'Retail', country: 'IN', role: 'owner', planId: 3 }, { name: 'Growth', description: 'For teams', features: [{ name: 'Ads' }, { key: 'reports' }] });
    assert.equal(w.role, 'Owner'); assert.equal(w.plan.name, 'Growth'); assert.deepEqual(w.plan.features, ['Ads', 'reports']);
  });
  test('no plan means no limits, said plainly; a plan still loading is unknown', () => {
    assert.match(s.workspaceOverview({ name: 'A' }, null).plan.detail, /every feature is available/);
    assert.equal(s.workspaceOverview({ name: 'A' }, undefined).plan, undefined);
    assert.equal(s.workspaceOverview(null, null), null);
  });
});

describe('preferences are gone', () => {
  test('there is no autonomy summary any more: the controls are in Ads > Optimization', () => {
    assert.equal(s.autonomySummary, undefined);
  });
});

describe('Settings navigation and pages', () => {
  test('tabs are configuration; marketing pages stay under More; Business Brain is not a tab', () => {
    assert.deepEqual(settings.items.filter((i) => !i.more).map((i) => i.href), ['/settings/profile', '/settings', '/settings/accounts', '/settings/workspace', '/settings/billing', '/settings/usage']);
    for (const h of ['/profile', '/settings/preferences', '/brand', '/products', '/social-accounts', '/business-brain', '/personas', '/competitors', '/customer-language']) assert.ok(!settings.items.some((i) => i.href === h), `${h} is a view now`);
    assert.deepEqual(settings.items.filter((i) => i.more).map((i) => i.href), [], 'Settings has no More dropdown');
    assert.deepEqual(settings.items.map((i) => i.href).slice(-2), ['/settings/billing', '/settings/usage'], 'Page usage sits next to Billing');
    assert.ok(!settings.items.some((i) => i.href === '/settings/advanced' || i.href === '/workspace'), 'Advanced tools and Switch business are gone from Settings: businesses are switched on the Workspace page and in the left menu');
    assert.equal((legacyRoute('/workspace') || {}).to, '/settings/workspace');
    assert.equal((legacyRoute('/settings/advanced') || {}).to, '/settings');
    assert.ok(subNavFor('/settings/accounts'));
  });
  test('no label promises something the product does not have', () => {
    for (const i of settings.items) assert.ok(!/team|roles|permission|invoice|credit|notification/i.test(i.label), i.label);
  });
  test('the pages use the shared frame, sections and existing queries only', () => {
    for (const f of ['pages/settings/accounts.js', 'pages/settings/workspace.js']) { const t = read(f); assert.match(t, /<SettingsPage /, f); assert.match(t, /<Section /, f); assert.ok(!/(^|[^a-zA-Z])fetch\(|axios/.test(t), f); }
    assert.match(read('pages/settings/accounts.js'), /useGetSocialAccountsQuery[\s\S]*useGetMetaAdAccountsQuery[\s\S]*useGetGoogleAdAccountsQuery/);
    assert.match(read('pages/settings/profile.js'), /<SettingsPage [^>]*title="Your profile"/); assert.match(read('pages/settings/preferences.js'), /LegacyRedirect from="\/settings\/preferences"/);
    const ws = read('pages/settings/workspace.js');
    assert.match(ws, /useGetOrganizationsQuery/); assert.match(ws, /switchOrganization\(o\.id\)/, 'a business can be switched to from this page'); assert.match(ws, /href: '\/workspace\/new'/, 'and a new one created from it');
    assert.ok(!/router\.push/.test(ws), 'switching keeps you on the page');
    assert.match(read('components/layout/WorkspaceSwitcher.js'), /href="\/settings\/workspace"[\s\S]*Manage workspaces/, 'Manage workspaces opens the Workspace page');
    assert.match(read('pages/workspace/index.js'), /LegacyRedirect from="\/workspace"/);
    assert.match(read('store/api/planApi.js'), /\/plans\/\$\{planId\}/);
  });
  test('old addresses still exist as pages', () => {
    for (const f of ['components/settings/panels/SocialAccountsPanel.js', 'components/settings/panels/BrandProfilePanel.js', 'components/settings/panels/ProductsPanel.js', 'components/settings/panels/BrandVoicePanel.js', 'components/settings/panels/PersonasPanel.js', 'components/settings/panels/CompetitorsPanel.js', 'components/settings/panels/CustomerLanguagePanel.js', 'pages/workspace/index.js']) assert.ok(read(f).length > 0, f);
  });
});
