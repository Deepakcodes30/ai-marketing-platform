import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const { NAV_SECTIONS, PRIMARY_SECTION_KEYS, FOOTER_SECTION_KEYS, subNavFor, locate } = await import('../src/constants/navigation.js');
const h = await import('../src/utils/home.js');
const { LEGACY_ROUTES } = await import('../src/constants/legacyRoutes.js');
const SRC = join(import.meta.dirname, '..', 'src');
const read = (p) => readFileSync(join(SRC, p), 'utf8');
const tabs = (key) => NAV_SECTIONS.find((s) => s.key === key).items.filter((i) => !i.more).map((i) => i.label);

// The final target navigation (Step 27 of the plan), checked as a whole.
describe('the final target navigation', () => {
  test('six places: five working areas, then Settings', () => {
    assert.deepEqual(NAV_SECTIONS.map((s) => s.label), ['Home', 'Content', 'Ads', 'Inbox', 'Analytics', 'Settings']);
    assert.deepEqual(PRIMARY_SECTION_KEYS, ['home', 'content', 'ads', 'inbox', 'analytics']); assert.deepEqual(FOOTER_SECTION_KEYS, ['settings']);
  });
  test('Content: Overview, Calendar, Drafts, Scheduled, Published, Library, Content Pillars', () => { assert.deepEqual(tabs('content'), ['Overview', 'Calendar', 'Drafts', 'Scheduled', 'Published', 'Library', 'Content Pillars']); });
  test('Ads: Overview, Campaigns, Creative, Insights', () => { assert.deepEqual(tabs('ads'), ['Overview', 'Campaigns', 'Creative', 'Insights']); });
  test('Analytics: Overview, Content, Ads, Audience, AI Insights, Reports, Experiments', () => { assert.deepEqual(tabs('analytics'), ['Overview', 'Content', 'Ads', 'Audience', 'AI Insights', 'Reports', 'Experiments']); });
  test('Settings: Your profile, Brand & Business, Connected accounts, Workspace, Billing, Page usage', () => { assert.deepEqual(tabs('settings'), ['Your profile', 'Brand & Business', 'Connected accounts', 'Workspace', 'Billing', 'Page usage']); });
  test('Inbox is one page whose type filter covers comments, messages and mentions', () => {
    assert.equal(NAV_SECTIONS.find((s) => s.key === 'inbox').items.length, 1); assert.equal(subNavFor('/inbox'), null);
    assert.match(read('pages/inbox/index.js'), /TYPE_LABELS = \{ comment: 'Comment', message: 'Message', mention: 'Mention' \}/);
  });
  test('Home shows overview, AI recommendations, needs attention, marketing health and recent activity', () => {
    const files = ['components/home/KpiStrip.js', 'components/home/CmoPlan.js', 'components/home/NeedsAttention.js', 'components/home/Health.js', 'components/home/RecentActivity.js'];
    const ids = ['', 'plan', 'needs-attention', 'health', 'recent-activity'];
    files.forEach((f, i) => assert.match(read(f), ids[i] ? new RegExp(`id="${ids[i]}"`) : /aria-label="Marketing overview"/, f));
    const d = read('pages/dashboard.js'); for (const c of ['KpiStrip', 'CmoPlan', 'NeedsAttention', 'Health', 'RecentActivity']) assert.match(d, new RegExp(`<${c} organizationId`), c);
  });
  test('every tab is a real page and nothing is duplicated', () => {
    const all = NAV_SECTIONS.flatMap((s) => s.items.map((i) => i.href)); assert.equal(new Set(all).size, all.length);
    for (const s of NAV_SECTIONS) if (s.items.length > 1) assert.ok(subNavFor(s.href).tabs.length <= (['analytics', 'content'].includes(s.key) ? 7 : 6), s.key);
  });
});

describe('Billing shows only what exists', () => {
  test('the plan comes from the account; usage, credits and invoices are said not to exist yet; Workspace no longer repeats the plan', () => {
    const b = read('pages/settings/billing.js'); assert.match(b, /useGetBillingQuery/); assert.ok(!/Usage, credits and invoices are not available yet/.test(b)); assert.match(b, /runCheckout/);
    assert.ok(!/id="plan"/.test(read('pages/settings/workspace.js')) && !/useGetPlanQuery/.test(read('pages/settings/workspace.js')));
    assert.ok(LEGACY_ROUTES.some((r) => r.redirect && r.from === '/profile' && r.to === '/settings/profile'));
    assert.ok(LEGACY_ROUTES.some((r) => r.redirect && r.from === '/settings/preferences' && r.to === '/settings/profile'));
  });
});

describe('Recent activity is only what was published', () => {
  const posts = [{ id: 1, status: 'published', publishedAt: '2026-10-05T10:00:00Z', platform: 'instagram', socialAccount: { accountName: 'brandig' }, caption: 'First' }, { id: 2, status: 'draft', caption: 'Not out' }, { id: 3, status: 'published', publishedAt: '2026-10-07T10:00:00Z', platform: 'linkedin', caption: `  ${'x'.repeat(150)}  ` }, { id: 4, status: 'scheduled', scheduledAt: '2026-10-09T10:00:00Z' }, { id: 5, status: 'failed' }];
  test('published posts only, newest first, capped, with a short caption', () => {
    const r = h.recentPublished(posts); assert.deepEqual(r.map((x) => x.id), [3, 1]); assert.equal(r[1].where, 'brandig'); assert.equal(r[0].where, 'linkedin'); assert.ok(r[0].caption.length <= 101 && r[0].caption.endsWith('…'));
    assert.equal(h.recentPublished(Array.from({ length: 9 }, (_, i) => ({ id: i, status: 'published', publishedAt: `2026-10-0${i + 1}T00:00:00Z` }))).length, 5);
    assert.deepEqual(h.recentPublished(null), []); assert.deepEqual(h.recentPublished([{ id: 1, status: 'draft' }]), []);
  });
  test('it reads the posts the app already lists and has no mutation', () => { const t = read('components/home/RecentActivity.js'); assert.match(t, /useGetSocialPostsQuery/); assert.ok(!/Mutation/.test(t)); });
});
