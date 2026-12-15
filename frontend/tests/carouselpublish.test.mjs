import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const u = await import('../src/utils/carouselPublish.js');
const g = await import('../src/utils/generated.js');
const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
const car = { id: 7, status: 'completed', coverImageUrl: 'c0', slides: [{ imageUrl: 'c1' }, { imageUrl: 'c2' }] };

describe('what goes out', () => {
  test('every frame in posting order: cover first; a carousel that is not finished cannot be posted', () => {
    assert.deepEqual(u.carouselFrames(car), ['c0', 'c1', 'c2']);
    assert.deepEqual(u.carouselFrames({ coverImageUrl: 'a', slides: [{}, { imageUrl: 'b' }] }), ['a', 'b']);
    assert.equal(u.canPublish(car), true); assert.equal(u.canPublish({ ...car, status: 'pending' }), false); assert.equal(u.canPublish(null), false); assert.equal(u.canPublish({ status: 'completed' }), false);
  });
  test('the create screen keeps the carousel id, and its parts become what the publish panel reads', () => {
    const parts = g.carouselParts({ id: 9, coverImageUrl: 'x0', slides: [{ imageUrl: 'x1', heading: 'h' }], status: 'completed' });
    assert.equal(parts.id, 9); assert.deepEqual(u.carouselFrames(u.carouselFromParts(parts)), ['x0', 'x1']); assert.equal(u.canPublish(u.carouselFromParts(parts)), true);
    assert.equal(g.carouselParts({}).id, null);
  });
});

describe('the accounts', () => {
  const accts = [{ id: 1, platform: 'instagram', accountName: 'ig1', status: 'connected' }, { id: 2, platform: 'instagram', accountName: 'ig2', status: 'connected' }, { id: 3, platform: 'facebook', accountName: 'fb', status: 'connected' }, { id: 4, platform: 'facebook', status: 'expired' }, { id: 5, platform: 'tiktok', status: 'connected' }];
  test('only connected Instagram and Facebook accounts are offered', () => { assert.deepEqual(u.publishTargets(accts, 4).map((t) => t.id), [1, 2, 3]); });
  test('Instagram is switched off, with the reason, past 10 slides; Facebook is not', () => {
    const t = u.publishTargets(accts, 12); assert.match(t[0].blocked, /at most 10 slides; this one has 12/); assert.equal(t[2].blocked, '');
    assert.equal(u.publishTargets(accts, 10)[0].blocked, '');
  });
  test('the first usable account of each platform is chosen to begin with', () => {
    assert.deepEqual(u.defaultTargets(u.publishTargets(accts, 4)), ['1', '3']);
    assert.deepEqual(u.defaultTargets(u.publishTargets(accts, 12)), ['3'], 'a blocked Instagram account is not chosen');
    assert.deepEqual(u.defaultTargets([]), []);
  });
});

describe('when', () => {
  const now = new Date('2026-12-15T10:00:00').getTime();
  test('now is fine; a time that has passed is not; a time ahead is', () => {
    assert.equal(u.whenProblem('', now), ''); assert.match(u.whenProblem('2026-12-15T09:00', now), /already passed/); assert.equal(u.whenProblem('2026-12-15T11:00', now), ''); assert.match(u.whenProblem('nope', now), /not a valid/);
  });
  test('the button says what will happen', () => {
    assert.equal(u.publishLabel(1, ''), 'Publish to 1 account now'); assert.equal(u.publishLabel(2, ''), 'Publish to 2 accounts now'); assert.equal(u.publishLabel(2, '2026-12-16T09:00'), 'Schedule for 2 accounts');
  });
  test('the request: no time means now (no scheduledAt); a time is sent as UTC', () => {
    const now_ = u.publishBody({ carouselId: 7, accountIds: ['1', '3'], caption: 'hi', when: '' }); assert.deepEqual(now_, { sourceType: 'carousel', sourceId: 7, accountIds: [1, 3], caption: 'hi' });
    const later = u.publishBody({ carouselId: 7, accountIds: ['1'], caption: '', when: '2026-12-16T09:00' }); assert.equal(later.scheduledAt, new Date('2026-12-16T09:00').toISOString());
  });
  test('one line for what happened', () => {
    assert.equal(u.summarizeResults([{ outcome: 'published' }, { outcome: 'scheduled' }, { outcome: 'failed' }]), '1 published, 1 scheduled, 1 did not go through');
    assert.equal(u.summarizeResults([]), 'Nothing was posted.');
  });
});

describe('the screens', () => {
  test('"Open the carousel" no longer links to the page you are already on; "Post it from the Library" is gone; the publish panel is on the create result and on each card', () => {
    const r = read('../src/components/content/create/Results.js');
    assert.doesNotMatch(r, /Post it from the Library/); assert.match(r, /data-open-carousel/); assert.match(r, /scrollIntoView/); assert.match(r, /PublishCarousel/);
    const c = read('../src/components/content/library/CarouselsPanel.js');
    assert.match(c, /id=\{`carousel-\$\{carousel\.id\}`\}/); assert.match(c, /PublishCarousel/); assert.match(c, /data-post-carousel/);
    const p = read('../src/components/content/PublishCarousel.js');
    for (const k of ['data-publish-account', 'data-when="later"', 'datetime-local', 'data-publish-go', 'usePublishFromSourceMutation']) assert.ok(p.includes(k), k);
    assert.match(read('../src/store/api/socialPostApi.js'), /social-posts\/publish-source/);
  });
});

describe('videos', () => {
  test('only a finished video with a file can be posted; the request names it as a video', () => {
    assert.equal(u.canPublishVideo({ status: 'completed', videoUrl: 'v.mp4' }), true);
    for (const bad of [null, { status: 'pending', videoUrl: 'v' }, { status: 'completed' }, { status: 'failed', videoUrl: 'v' }]) assert.equal(u.canPublishVideo(bad), false);
    assert.deepEqual(u.publishBody({ sourceType: 'video', sourceId: 5, accountIds: ['3'], caption: 'c', when: '' }), { sourceType: 'video', sourceId: 5, accountIds: [3], caption: 'c' });
  });
  test('a list is asked again only while something recent is still being made', () => {
    const now = Date.parse('2026-12-15T10:00:00Z');
    assert.equal(u.hasPendingWithin([{ status: 'pending', createdAt: '2026-12-15T09:50:00Z' }], now), true);
    assert.equal(u.hasPendingWithin([{ status: 'pending', createdAt: '2026-12-15T08:00:00Z' }], now), false, 'stuck for hours: not waited for');
    assert.equal(u.hasPendingWithin([{ status: 'completed' }, { status: 'failed' }], now), false); assert.equal(u.hasPendingWithin(undefined, now), false);
    assert.equal(u.hasPendingWithin([{ status: 'pending' }], now), true, 'no date: treated as recent');
  });
  test('screens: the video card posts, "Open the video" scrolls, a failed video is not called "being made", both lists poll', () => {
    const v = read('../src/components/content/library/VideosPanel.js'); assert.match(v, /data-post-video/); assert.match(v, /pollingInterval: pollMs/); assert.match(v, /id=\{`video-\$\{video\.id\}`\}/);
    assert.match(read('../src/components/content/library/CarouselsPanel.js'), /pollingInterval: pollMs/);
    const r = read('../src/components/content/create/Results.js'); assert.match(r, /data-open-video/); assert.match(r, /Your video is ready/);
    const f = read('../src/components/content/create/CreateFlow.js'); assert.match(f, /made\.status === 'failed'/); assert.match(f, /Nothing was charged/);
  });
});
