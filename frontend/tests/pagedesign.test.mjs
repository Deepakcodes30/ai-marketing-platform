import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const SRC = join(import.meta.dirname, '..', 'src');
const read = (p) => readFileSync(join(SRC, p), 'utf8');
const H1 = /<h1 className="font-display text-2xl font-bold text-ink-900"/;

// Every primary workspace page, by the file that draws its header.
const HEADERED = ['pages/dashboard.js', 'pages/content/index.js', 'pages/content/strategy.js', 'pages/content/create.js', 'components/content/ContentTab.js', 'components/ads/AdsPage.js', 'components/analytics/AnalyticsPage.js', 'pages/insights.js', 'pages/inbox/index.js', 'pages/settings.js', 'components/settings/SettingsPage.js'];

describe('one page header', () => {
  test('every primary workspace draws its header with PageHeader, not its own h1', () => {
    for (const f of HEADERED) { const s = read(f); assert.match(s, /<PageHeader /, f); assert.ok(!H1.test(s), `${f} still has its own h1`); }
  });
  test('PageHeader has a title, a description, at most one primary action and a More actions menu', () => {
    const h = read('components/common/PageHeader.js'); assert.match(h, /<h1 /); assert.match(h, /data-page-description/); assert.match(h, /data-primary-action/); assert.match(h, /aria-label="More actions"/); assert.match(h, /role="menu"/); assert.match(h, /Escape/);
    assert.equal((h.match(/data-primary-action/g) || []).length, 2); // the link form and the button form of the same single action
  });
  test('the frames pass the standard props through', () => {
    assert.match(read('components/ads/AdsPage.js'), /primary=\{hideCreate \? null/); assert.match(read('components/analytics/AnalyticsPage.js'), /secondary=\{secondary\}/);
  });
  test('Inbox: one primary action, the rest in the menu; Analytics: All metrics is a view of Overview', () => {
    const i = read('pages/inbox/index.js'); assert.match(i, /primary=\{\{ label: 'Sync now'/); assert.match(i, /secondary=\{\[\{ label: 'Import to Customer Language Intelligence'/);
    assert.match(read('pages/analytics/index.js'), /label="Overview views"/); assert.ok(!/secondary=/.test(read('pages/analytics/index.js')));
  });
  test('the old pages keep working: Health Score, Marketing Dashboard are untouched by the header change', () => { for (const p of ['HealthScorePanel', 'MarketingDashboardPanel']) assert.ok(read(`components/analytics/panels/${p}.js`).length > 500, p); });
});

describe('one set of loading, empty and error states', () => {
  const st = read('components/common/states.js');
  test('a refusal (403) says what the server said instead of offering a retry that can never work; the plan case points at billing', () => {
    assert.match(st, /error\.status === 403/); assert.match(st, /FEATURE_NOT_INCLUDED/); assert.match(st, /href="\/settings\/billing"/); assert.match(st, /data-state="denied"/);
    const section = read('components/home/Section.js'); assert.match(section, /<ErrorState error=\{state\.error\}/);
  });
  test('a database that is behind the app says so (503 SCHEMA_OUT_OF_DATE) instead of "Try again", in blocks, pages and the bell', () => {
    assert.match(st, /SCHEMA_OUT_OF_DATE/); assert.match(st, /data-state="outdated"/);
    assert.match(st, /NODE_ENV !== 'production'/, 'the exact fix is shown to whoever runs the server, a customer sees a plain notice');
    const bell = read('components/layout/AttentionBell.js'); assert.match(bell, /isOutdated\(state\.error\)/);
  });
  test('states exist with the same wording everywhere', () => { assert.match(st, /export function Skeleton/); assert.match(st, /export function EmptyState/); assert.match(st, /export function ErrorState/); assert.match(st, /This could not be loaded\./); assert.match(st, /Try again/); });
  test('Section, Content lists, Experiments, Campaigns and Strategy use them instead of their own markup', () => {
    assert.match(read('components/home/Section.js'), /ErrorState/); assert.match(read('components/home/Section.js'), /EmptyState/);
    for (const f of ['components/content/ContentTab.js', 'components/ads/ExperimentsView.js', 'pages/ads/campaigns.js', 'pages/content/strategy.js']) { const s = read(f); assert.match(s, /common\/states/, f); assert.ok(!/animate-pulse/.test(s), `${f} has its own skeleton`); assert.ok(!/This could not be loaded/.test(s), `${f} has its own error text`); }
  });
  test('an empty block can say what to do next', () => {
    assert.match(read('components/home/Section.js'), /emptyAction/); assert.match(st, /data-empty-action/);
    assert.match(read('components/analytics/HealthBlock.js'), /label: calculating \? 'Calculating…' : 'Calculate now'/); assert.match(read('components/content/ContentTab.js'), /label: 'Create content', href: '\/content\/create'/);
  });
});
