import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const { ADVANCED_GROUPS } = await import('../src/constants/advancedTools.js');
const { NAV_SECTIONS, PRIMARY_SECTION_KEYS, FOOTER_SECTION_KEYS, locate } = await import('../src/constants/navigation.js');
const { LEGACY_ROUTES } = await import('../src/constants/legacyRoutes.js');
const SRC = join(import.meta.dirname, '..', 'src');
const read = (p) => readFileSync(join(SRC, p), 'utf8');
const tools = ADVANCED_GROUPS.flatMap((g) => g.tools);

describe('Advanced tools is a directory of pages that exist', () => {
  test('every tool is a real navigation page (not a redirect), listed once, with a description', () => {
    const seen = new Set(); const redirected = new Set(LEGACY_ROUTES.filter((r) => r.redirect).map((r) => r.from));
    for (const t of tools) { assert.ok(t.label || locate(t.href).item.label, t.href); assert.ok(locate(t.href), `${t.href} is in the navigation`); assert.ok(!redirected.has(t.href), `${t.href} is not a redirect`); assert.ok(!seen.has(t.href), `${t.href} listed twice`); seen.add(t.href); assert.ok(t.does && t.does.length > 15, t.href); }
  });
  test('it covers what the plan names: experiments, optimization, detailed intelligence, research and diagnostics', () => {
    for (const h of ['/analytics/experiments', '/ads/campaigns?view=optimization', '/insights?view=content-dna', '/ads/creative?view=dna&platform=meta', '/ads/creative?view=analysis&platform=meta', '/ads/insights?view=search&platform=google', '/settings?view=competitors', '/settings/usage']) assert.ok(tools.some((t) => t.href === h), h);
    assert.ok(ADVANCED_GROUPS.length <= 6);
  });
  test('nothing is invented: no technical-diagnostics page that does not exist', () => { assert.ok(ADVANCED_GROUPS.find((g) => g.key === 'diagnostics').tools.every((t) => locate(t.href))); });
});

describe('it does not become another sidebar', () => {
  test('it is not a sidebar row or a Settings tab, only under Settings → More', () => {
    assert.deepEqual(PRIMARY_SECTION_KEYS, ['home', 'content', 'ads', 'inbox', 'analytics']); assert.deepEqual(FOOTER_SECTION_KEYS, ['settings']); assert.equal(NAV_SECTIONS.length, 6);
    const item = NAV_SECTIONS.find((s) => s.key === 'settings').items.find((i) => i.href === '/settings/advanced'); assert.ok(item && item.more);
    assert.equal(NAV_SECTIONS.find((s) => s.key === 'settings').items.filter((i) => !i.more).length, 5);
  });
  test('the pages stay in their own sections too: nothing is moved or removed', () => {
    for (const t of tools) if (t.href !== '/settings/usage') assert.ok(!t.href.startsWith('/settings/advanced'), t.href);
    for (const h of ['/ads/campaigns', '/ads/creative', '/ads/insights', '/analytics', '/insights']) assert.ok(locate(h).item.more || locate(h).section, h);
  });
  test('the page only links: no data loading, no mutation, labels come from the navigation', () => {
    const p = read('pages/settings/advanced.js'); assert.ok(!/Query|Mutation|fetch\(/.test(p)); assert.match(p, /locate\(t\.href\)/); assert.match(p, /t\.label \|\|/); assert.match(p, /<SettingsPage /);
  });
});
