import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const c = await import('../src/utils/content.js');
const nav = await import('../src/constants/navigation.js');
const SRC = join(import.meta.dirname, '..', 'src');
const read = (p) => readFileSync(join(SRC, p), 'utf8');

const P = (id, status, extra = {}) => ({ id, status, approvalStatus: 'pending', caption: `post ${id}`, ...extra });

describe('groupPosts', () => {
  const posts = [
    P(1, 'draft', { createdAt: '2026-10-01T00:00:00Z' }),
    P(2, 'draft', { approvalStatus: 'approved', createdAt: '2026-10-05T00:00:00Z' }),
    P(3, 'failed', { createdAt: '2026-10-03T00:00:00Z' }),
    P(4, 'scheduled', { approvalStatus: 'approved', scheduledAt: '2026-10-20T10:00:00Z' }),
    P(5, 'scheduled', { approvalStatus: 'approved', scheduledAt: '2026-10-10T10:00:00Z' }),
    P(6, 'published', { publishedAt: '2026-09-01T10:00:00Z' }),
    P(7, 'published', { publishedAt: '2026-09-20T10:00:00Z' }),
    P(8, 'draft', { approvalStatus: 'rejected', createdAt: '2026-10-06T00:00:00Z' }),
  ];
  const g = c.groupPosts(posts);
  test('drafts = drafts + failed; awaiting approval first, then failed, then the rest newest first', () => {
    assert.deepEqual(g.drafts.map((p) => p.id), [1, 3, 8, 2]);
    assert.deepEqual(g.awaiting.map((p) => p.id), [1]); assert.deepEqual(g.failed.map((p) => p.id), [3]);
  });
  test('scheduled soonest first; published newest first', () => {
    assert.deepEqual(g.scheduled.map((p) => p.id), [5, 4]); assert.deepEqual(g.published.map((p) => p.id), [7, 6]);
  });
  test('every post lands in exactly one of the three tabs', () => {
    assert.equal(g.drafts.length + g.scheduled.length + g.published.length, posts.length);
  });
  test('awaiting approval means a draft that is pending - a pending scheduled/published/failed post is not', () => {
    assert.equal(c.isAwaitingApproval(P(1, 'draft')), true); assert.equal(c.isAwaitingApproval(P(1, 'failed')), false); assert.equal(c.isAwaitingApproval(P(1, 'scheduled')), false);
    assert.equal(c.isAwaitingApproval(P(1, 'draft', { approvalStatus: 'approved' })), false);
    assert.equal(c.blockedByApproval(P(1, 'scheduled')), true); assert.equal(c.blockedByApproval(P(1, 'scheduled', { approvalStatus: 'approved' })), false); assert.equal(c.blockedByApproval(P(1, 'draft')), false); assert.equal(c.blockedByApproval(P(1, 'published')), false);
  });
  test('missing or odd data does not throw', () => {
    for (const bad of [undefined, null, [], 'x', {}]) { const r = c.groupPosts(bad); assert.deepEqual([r.drafts.length, r.scheduled.length, r.published.length], [0, 0, 0]); }
    assert.deepEqual(c.groupPosts([P(1, 'scheduled'), P(2, 'scheduled', { scheduledAt: '2026-10-01T00:00:00Z' })]).scheduled.map((p) => p.id), [2, 1]);
  });
});

describe('overviewCounts', () => {
  test('four counts, each linking to the place that lists them; awaiting approval includes a scheduled post that is not approved yet (the same number Home shows)', () => {
    const g = c.groupPosts([P(1, 'draft'), P(2, 'failed'), P(3, 'scheduled'), P(4, 'published'), P(5, 'published')]);
    const o = c.overviewCounts(g);
    assert.deepEqual(o.map((x) => [x.label, x.value, x.href]), [['Awaiting approval', 2, '/content/library?type=posts'], ['Scheduled', 1, '/content/scheduled'], ['Published', 2, '/content/published'], ['Failed to publish', 1, '/content/drafts']]);
  });
});

describe('thisWeek', () => {
  const today = new Date(2026, 9, 9);
  const e = (id, d) => ({ id, scheduledDate: d });
  test('today through the next 6 days, in date order; earlier and later days excluded', () => {
    const r = c.thisWeek([e(1, '2026-10-08'), e(2, '2026-10-15'), e(3, '2026-10-16'), e(4, '2026-10-09'), e(5, '2026-10-12')], today);
    assert.deepEqual(r.map((x) => x.id), [4, 5, 2]);
  });
  test('works across a month end', () => { assert.deepEqual(c.thisWeek([e(1, '2026-11-02'), e(2, '2026-11-05'), e(3, '2026-11-06')], new Date(2026, 9, 30)).map((x) => x.id), [1, 2]); });
  test('bad input is empty', () => { assert.deepEqual(c.thisWeek(undefined, today), []); });
});

describe('batches and snippets', () => {
  test('recentBatches newest first, max 3', () => {
    const b = [1, 2, 3, 4].map((i) => ({ id: i, createdAt: `2026-10-0${i}T00:00:00Z` }));
    assert.deepEqual(c.recentBatches(b).map((x) => x.id), [4, 3, 2]); assert.deepEqual(c.recentBatches(undefined), []);
  });
  test('batchLine says what state it is in, with correct plurals', () => {
    assert.equal(c.batchLine({ status: 'generating', requestedCount: 1 }), 'Generating 1 post');
    assert.equal(c.batchLine({ status: 'ready', requestedCount: 7 }), '7 posts ready to review');
    assert.equal(c.batchLine({ status: 'failed', requestedCount: 2 }), '2 posts - generation failed');
  });
  test('snippet collapses whitespace and cuts long text', () => {
    assert.equal(c.snippet('a  b\n c'), 'a b c'); assert.equal(c.snippet(null), ''); assert.equal(c.snippet('x'.repeat(200), 10).length, 10); assert.ok(c.snippet('x'.repeat(200), 10).endsWith('…'));
  });
});

describe('the Content section', () => {
  const content = nav.NAV_SECTIONS.find((s) => s.key === 'content');
  test('tabs are Overview, Calendar, Drafts, Scheduled, Published, Library, Content Pillars - in that order; strategy is on Home and brand voice is in Settings, so neither is here', () => {
    assert.deepEqual(content.items.filter((i) => !i.more).map((i) => i.label), ['Overview', 'Calendar', 'Drafts', 'Scheduled', 'Published', 'Library', 'Content Pillars']);
    assert.deepEqual(content.items.filter((i) => i.more).map((i) => i.href), []);
    for (const gone of ['/content/strategy', '/brand-voice']) assert.ok(!content.items.some((i) => i.href === gone), gone);
  });
  test('the sidebar row opens the new Overview; the old addresses now open the Library', () => {
    assert.equal(content.href, '/content');
    for (const h of ['/content/create', '/content-calendar', '/content/library']) assert.equal(nav.sectionForPath(h).key, 'content', h);
  });
  test('the new pages highlight their own tab, and /content-calendar is not mistaken for /content', () => {
    const cur = (p) => nav.subNavFor(p).current.href;
    assert.equal(cur('/content'), '/content'); assert.equal(cur('/content/drafts'), '/content/drafts'); assert.equal(cur('/content/published'), '/content/published'); assert.equal(cur('/content-calendar'), '/content-calendar');
  });
  test('the calendar is unchanged, and every moved page is a Library panel that still does its whole job', () => {
    assert.match(read('pages/content-calendar/index.js'), /Content calendar/); assert.match(read('pages/content-calendar/index.js'), /Generate automatically/); assert.match(read('components/content/library/BatchesPanel.js'), /useGenerateContentBatchMutation/);
    assert.match(read('components/content/library/PostsPanel.js'), /usePublishSocialPostNowMutation/); assert.match(read('components/content/library/PastPostsPanel.js'), /useImportExternalPostsMutation/);
  });
});

describe('component contracts', () => {
  test('Overview reads existing endpoints only, scoped to the active organization, and links to Create', () => {
    const s = read('pages/content/index.js');
    for (const h of ['useGetSocialPostsQuery', 'useGetCalendarEntriesQuery', 'useGetContentBatchesQuery']) assert.match(s, new RegExp(h));
    assert.match(s, /skip: !organizationId/); assert.match(s, /href: '\/content\/create'/); assert.match(s, /useAuthGuard/); assert.match(s, /useWorkspaceGuard/);
  });
  test('Drafts, Scheduled and Published are thin pages over one component, and approve/reject use the same endpoints as the Library Posts panel', () => {
    for (const t of ['drafts', 'scheduled', 'published']) assert.match(read(`pages/content/${t}.js`), new RegExp(`tab="${t}"`));
    const l = read('components/content/PostList.js'); assert.match(l, /useApproveSocialPostMutation/); assert.match(l, /useRejectSocialPostMutation/); assert.match(l, /href="\/content\/library\?type=posts"/);
    assert.match(read('components/content/ContentTab.js'), /skip: !organizationId/);
  });
  test('only pending drafts get Approve/Reject; published and upcoming rows are read-only', () => {
    const l = read('components/content/PostList.js'); assert.match(l, /needsApproval && \(/); assert.match(l, /blockedByApproval\(post\)/); assert.match(l, /data-blocked/); assert.match(read('components/content/ContentTab.js'), /actions=\{tab !== 'published'\}/);
  });
});

test('the Content overview has a Connect social accounts button that opens Settings > Connected accounts', () => {
  const t = readFileSync(new URL('../src/pages/content/index.js', import.meta.url), 'utf8');
  assert.match(t, /link=\{\{ label: 'Connect social accounts', href: '\/settings\/accounts\?view=social'/);
  assert.match(readFileSync(new URL('../src/components/common/PageHeader.js', import.meta.url), 'utf8'), /data-header-link/);
});

describe('the calendar says where each day stands', () => {
  const E = (posts, extra = {}) => ({ id: 1, topic: 'Monday tip', platform: 'instagram', format: 'Reel', approvalStatus: 'approved', status: 'planned', posts, ...extra });
  test('a day with no post is only planned; a rejected day is rejected whatever its posts say', () => {
    assert.equal(c.entryState(E([])), 'planned'); assert.equal(c.entryState(E(undefined)), 'planned');
    assert.equal(c.entryState(E([{ status: 'scheduled', approvalStatus: 'approved' }], { approvalStatus: 'rejected' })), 'rejected');
  });
  test('published beats scheduled beats waiting for approval beats failed', () => {
    const sched = { status: 'scheduled', approvalStatus: 'approved' }; const wait = { status: 'scheduled', approvalStatus: 'pending' };
    assert.equal(c.entryState(E([sched, { status: 'published', approvalStatus: 'approved' }])), 'published');
    assert.equal(c.entryState(E([wait, sched])), 'scheduled');
    assert.equal(c.entryState(E([wait, { status: 'failed', approvalStatus: 'approved' }])), 'awaiting');
    assert.equal(c.entryState(E([{ status: 'failed', approvalStatus: 'approved' }])), 'failed');
    assert.equal(c.entryState(E([], { status: 'published' })), 'published');
  });
  test('a chip names the topic, and the time once scheduled; without a topic it falls back to platform and format', () => {
    const at = new Date(2026, 11, 20, 9, 30).toISOString();
    const t = c.chipText(E([{ status: 'scheduled', approvalStatus: 'approved', scheduledAt: at }]));
    assert.match(t, /^Monday tip · /); assert.match(t, /9:30/);
    assert.equal(c.chipText(E([])), 'Monday tip'); assert.equal(c.chipText(E([], { topic: null })), 'instagram Reel');
  });
  test('posts with no planned day still get a place on the calendar: the day they go out, on the person\'s own clock', () => {
    const at = new Date(2026, 11, 20, 23, 30).toISOString();
    const list = c.postsWithoutEntry([{ id: 1, status: 'scheduled', scheduledAt: at }, { id: 2, status: 'draft', scheduledAt: at }, { id: 3, status: 'scheduled', scheduledAt: at, calendarEntryId: 9 }, { id: 4, status: 'published', publishedAt: new Date(2026, 11, 1, 8).toISOString() }]);
    assert.deepEqual(list.map((p) => [p.id, p.day]), [[1, '2026-12-20'], [4, '2026-12-01']]);
  });
  test('the calendar page uses them, and no longer says nothing publishes by itself', () => {
    const page = read('pages/content-calendar/index.js');
    assert.match(page, /entryState/); assert.match(page, /data-loose-post/); assert.match(page, /id="calendar-legend"/); assert.doesNotMatch(page, /no automatic publishing/);
  });
  test('approving or scheduling a batch post refreshes Scheduled, Drafts and the Calendar; capturing followers refreshes the accounts', () => {
    const api = read('store/api/contentBatchApi.js');
    for (const name of ['approveBatchItem', 'autoScheduleContentBatch']) {
      const block = api.slice(api.indexOf(`${name}: builder.mutation`)); const tags = block.slice(block.indexOf('invalidatesTags'), block.indexOf('invalidatesTags') + 120);
      assert.match(tags, /'SocialPost'/, name); assert.match(tags, /'CalendarEntry'/, name);
    }
    assert.match(read('store/api/socialAccountApi.js').split('captureFollowerSnapshots')[1].slice(0, 500), /invalidatesTags: \['SocialAccount'/);
  });
});
