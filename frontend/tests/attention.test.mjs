import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const h = await import('../src/utils/home.js');
const { NAV_SECTIONS } = await import('../src/constants/navigation.js');
const SRC = join(import.meta.dirname, '..', 'src');
const read = (p) => readFileSync(join(SRC, p), 'utf8');

describe('one list for everything waiting', () => {
  test('approvals, drafts, optimization, anomalies, inbox and broken connections are all in it, connections first', () => {
    const items = h.attentionItems({ pendingApprovalCount: 3, draftCampaignCount: 1, googleDraftCampaignCount: 2, pendingOptimizationCount: 1, activeAnomalyCount: 2, unreadInboxCount: 4, escalatedComplaintCount: 1 }, { social: [{ id: 1, platform: 'instagram', status: 'expired' }], meta: [{ id: 2, status: 'revoked' }], google: [{ id: 3, status: 'revoked' }] });
    assert.deepEqual(items.map((i) => i.key).slice(0, 3), ['social:1', 'meta:2', 'google:3']);
    for (const k of ['pendingApprovalCount', 'draftCampaignCount', 'googleDraftCampaignCount', 'pendingOptimizationCount', 'activeAnomalyCount', 'unreadInboxCount', 'escalatedComplaintCount']) assert.ok(items.some((i) => i.key === k), k);
    assert.match(items.find((i) => i.key === 'social:1').label, /Instagram connection needs reconnecting/);
  });
  test('nothing waiting means an honest all-clear, and a paused account is not a problem', () => {
    assert.deepEqual(h.attentionItems({}, { social: [{ platform: 'instagram', status: 'paused' }, { platform: 'facebook', status: 'connected' }] }), []); assert.equal(h.attentionHeadline([]), 'Nothing needs your attention right now.');
  });
  test('every row has somewhere to go (an existing page)', () => {
    const all = h.attentionItems({ escalatedComplaintCount: 1, pendingApprovalCount: 1, contentItemsReadyCount: 1, draftCampaignCount: 1, googleDraftCampaignCount: 1, pendingOptimizationCount: 1, activeAnomalyCount: 1, unreadInboxCount: 1, unanalyzedAdCount: 1, unanalyzedGoogleAdCount: 1, readyForDnaReport: true, readyForGoogleAdDnaReport: true }, {});
    const pages = new Set(NAV_SECTIONS.flatMap((s) => s.items.map((i) => i.href)).concat(['/scheduler', '/content-batches', '/meta-ads', '/campaign-builder', '/creative-intelligence', '/google-creative-intelligence']));
    for (const i of all) { const path = i.href.split('?')[0]; assert.ok(pages.has(path), `${i.key} -> ${path}`); }
  });
});

describe('Home and the bell share one source', () => {
  const hook = read('hooks/useNeedsAttention.js'); const bell = read('components/layout/AttentionBell.js'); const home = read('components/home/NeedsAttention.js'); const shell = read('components/layout/AppLayout.js');
  test('the hook uses the four existing queries, skipped until there is an organization', () => {
    for (const q of ['useGetHomeSummaryQuery', 'useGetSocialAccountsQuery', 'useGetMetaAdAccountsQuery', 'useGetGoogleAdAccountsQuery']) assert.match(hook, new RegExp(q)); assert.match(hook, /skip: !organizationId/);
    const apis = [...hook.matchAll(/store\/api\/(\w+)'/g)].map((m) => m[1]); const existing = new Set(readdirSync(join(SRC, 'store', 'api')).map((f) => f.replace(/\.js$/, ''))); for (const a of apis) assert.ok(existing.has(a), a);
  });
  test('Home’s block and the bell both read the hook and neither has its own queries', () => {
    assert.match(home, /useNeedsAttention\(organizationId\)/); assert.match(bell, /useNeedsAttention\(organizationId/); for (const s of [home, bell]) assert.ok(!/useGet\w+Query/.test(s));
  });
  test('the shell shows the bell on every page, on desktop and phone', () => { assert.equal((shell.match(/<AttentionBell/g) || []).length, 2); assert.ok(!/showQuickCreate[^;]*AttentionBell/.test(shell)); });
  test('the bell is accessible: labelled with the count, a dialog, Escape/outside/navigation close, count capped at 9+', () => {
    assert.match(bell, /aria-label=\{label\}/); assert.match(bell, /Needs attention: \$\{count\}/); assert.match(bell, /role="dialog"/); assert.match(bell, /Escape/); assert.match(bell, /mousedown/); assert.match(bell, /router\.asPath/); assert.match(bell, /'9\+'/);
  });
  test('a failed load says so with Try again, instead of a silent empty bell', () => { assert.match(bell, /This could not be loaded\./); assert.match(bell, /Try again/); assert.match(bell, /isError/); });
  test('no notification pages: the sidebar is unchanged and the bell only links to existing pages', () => { assert.equal(NAV_SECTIONS.length, 6); assert.ok(!NAV_SECTIONS.some((s) => s.items.some((i) => /notif|attention|alert/i.test(i.href + i.label)))); assert.match(bell, /href="\/dashboard#needs-attention"/); });
});

describe('the bell stays inside the sidebar', () => {
  const layout = readFileSync(join(import.meta.dirname, '..', 'src/components/layout/AppLayout.js'), 'utf8');
  const bell = readFileSync(join(import.meta.dirname, '..', 'src/components/layout/AttentionBell.js'), 'utf8');
  test('the name beside the bell can shrink (min-w-0) so the bell is never pushed past the sidebar edge', () => {
    assert.match(layout, /className="flex min-w-0 items-center gap-2\.5"/); assert.match(layout, /<BrandMark size=\{32\} className="shrink-0" \/>/);
  });
  test('on desktop the pop-up opens inside the sidebar, not out over the page', () => {
    assert.match(layout, /panelClassName="md:left-3 md:right-3 md:w-auto"/); assert.match(layout, /className="relative shrink-0 border-b border-primary-100 p-4"/);
    assert.match(bell, /panelClassName = 'md:left-0 md:w-80'/); assert.match(bell, /\$\{panelClassName\}/);
  });
});
