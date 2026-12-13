// A post that may already be public is never published a second time on its own: the attempt is written down first, a lost answer leaves "needs a check", the platform is asked
// later, and a person can decide when it cannot say. All calls to Instagram and Facebook are stubbed.
const h = require('../helpers/db');
const http = require('../helpers/http');
const { test, describe, after, afterEach, before } = require('node:test');
const assert = require('node:assert/strict');
const axios = require('axios');
const { Op } = require('sequelize');
const postService = require('../../src/services/socialPost.service');
const instagram = require('../../src/services/social/platforms/instagram');
const { encrypt } = require('../../src/utils/tokenEncryption.util');
const { SocialPost } = h.models;

let srv;
before(async () => { srv = await http.start(); });
const madeOrgs = [];
// These tests use fixed post ids (PAGE_2, FB_9 ...); a post left over from an earlier run on the shared test database would count as "already owned by another post".
after(async () => { await h.models.SocialPost.destroy({ where: { organizationId: madeOrgs } }); await srv.close(); await h.sequelize.close(); });
const real = { post: axios.post, get: axios.get, err: console.error, log: console.log };
const savedWait = { ...instagram.wait };
afterEach(() => { axios.post = real.post; axios.get = real.get; console.error = real.err; console.log = real.log; Object.assign(instagram.wait, savedWait); });

const httpErr = (status) => Object.assign(new Error(`status ${status}`), { response: { status, data: { error: { message: `Meta says ${status}` } } } });
const timeoutErr = () => Object.assign(new Error('timeout of 30000ms exceeded'), { code: 'ECONNABORTED' });

// the platform: `publishCalls` counts the calls that make a post public. `onPublish` decides what each one does; `containerStatus` and `recent` answer the later lookups.
const platform = ({ onPublish = () => ({ id: 'IGPOST1' }), containerStatus = 'FINISHED', recent = [], lookupFails = false, publishedPosts = [] } = {}) => {
  const s = { publishCalls: 0, creates: 0 };
  axios.post = async (url) => {
    if (/\/media_publish$/.test(url) || /\/(feed|photos|videos)$/.test(url)) { s.publishCalls += 1; const r = onPublish(s.publishCalls); if (r instanceof Error) throw r; return { data: r }; }
    s.creates += 1; return { data: { id: 'CONT1' } };
  };
  axios.get = async (url, cfg) => {
    if (lookupFails) throw timeoutErr();
    if (/\/CONT1$/.test(url)) return { data: { status_code: containerStatus === 'READY' ? 'FINISHED' : containerStatus } };
    if (/\/media$/.test(url)) return { data: { data: recent } };
    if (/\/published_posts$/.test(url)) return { data: { data: publishedPosts } };
    return { data: { status_code: 'FINISHED' } };
  };
  console.error = () => {}; console.log = () => {};
  return s;
};

// the checks look at this test's own business only: posts other tests (or earlier runs on this database) left unsettled are not its concern
let lastOrg = null;
const reconcileMine = () => postService.reconcileUncertainPublishes({ organizationId: lastOrg });
const setup = async (platformName = 'instagram', vals = {}) => {
  const ws = await h.makeWorkspace(); lastOrg = ws.org; madeOrgs.push(ws.org);
  const acct = await h.row('social_accounts', { organization_id: ws.org, platform: platformName, platform_account_id: `A${h.unique()}`, account_name: 'x', access_token: encrypt('TOKEN'), connected_by_user_id: ws.owner.id, status: 'connected', connection_method: platformName === 'instagram' ? 'instagram_login' : 'facebook_login' });
  const id = await h.row('social_posts', { organization_id: ws.org, social_account_id: acct, platform: platformName, caption: 'Fresh drop today', media_type: platformName === 'instagram' ? 'image' : null, media_urls: JSON.stringify(['https://img.example/a.png']), status: 'scheduled', approval_status: 'approved', created_by_user_id: ws.owner.id, ...vals });
  return { ws, id };
};
const get = (id) => SocialPost.findByPk(id);
const ago = async (id, minutes) => SocialPost.update({ publishAttemptAt: new Date(Date.now() - minutes * 60000) }, { where: { id } });
const expectCheck = (promise) => assert.rejects(promise, (e) => e.code === 'PUBLISH_NEEDS_CHECK' && e.statusCode === 409);

describe('Instagram: an unknown outcome is never published again on its own', () => {
  test('timeout on the publishing call: the attempt and container are written down, the post is "needs a check", and pressing Publish again posts nothing', async () => {
    const { ws, id } = await setup();
    const p = platform({ onPublish: () => timeoutErr() });
    await assert.rejects(() => postService.publishNow(ws.org, ws.owner.id, id), (e) => e.statusCode === 502);
    const post = await get(id);
    assert.equal(post.status, 'failed'); assert.equal(post.needsPublishCheck, true); assert.equal(post.publishContainerId, 'CONT1'); assert.ok(post.publishAttemptAt);
    assert.match(post.errorMessage, /may or may not be posted/);
    await expectCheck(postService.publishNow(ws.org, ws.owner.id, id));
    assert.equal(p.publishCalls, 1, 'no second publishing call'); assert.equal(p.creates, 1, 'no second container either');
  });

  test('a server error (5xx) on the publishing call is unknown too; a refusal (4xx) is a plain failure that can be retried straight away', async () => {
    const a = await setup(); platform({ onPublish: () => httpErr(500) });
    await assert.rejects(() => postService.publishNow(a.ws.org, a.ws.owner.id, a.id));
    assert.equal((await get(a.id)).needsPublishCheck, true);
    const b = await setup(); const p = platform({ onPublish: (n) => (n === 1 ? httpErr(400) : { id: 'IGPOST2' }) });
    await assert.rejects(() => postService.publishNow(b.ws.org, b.ws.owner.id, b.id));
    const failed = await get(b.id); assert.equal(failed.needsPublishCheck, false); assert.equal(failed.publishAttemptAt, null); assert.equal(failed.status, 'failed');
    await postService.publishNow(b.ws.org, b.ws.owner.id, b.id);
    assert.equal((await get(b.id)).platformPostId, 'IGPOST2'); assert.equal(p.publishCalls, 2);
  });

  test('a failure before the publishing call (container creation) leaves no note and can be retried', async () => {
    const { ws, id } = await setup();
    axios.post = async () => { throw timeoutErr(); }; console.error = () => {};
    await assert.rejects(() => postService.publishNow(ws.org, ws.owner.id, id));
    const post = await get(id); assert.equal(post.needsPublishCheck, false); assert.equal(post.publishAttemptAt, null);
  });

  test('ten minutes later the container says PUBLISHED: the post becomes published, with its id, and nothing is posted again', async () => {
    const { ws, id } = await setup();
    const p = platform({ onPublish: () => timeoutErr() });
    await assert.rejects(() => postService.publishNow(ws.org, ws.owner.id, id));
    await ago(id, 11);
    platform({ containerStatus: 'PUBLISHED', recent: [{ id: 'IGMEDIA9', caption: 'Fresh drop today', timestamp: new Date().toISOString() }] });
    const r = await reconcileMine();
    assert.equal(r.published, 1);
    const post = await get(id);
    assert.equal(post.status, 'published'); assert.equal(post.platformPostId, 'IGMEDIA9'); assert.equal(post.needsPublishCheck, false); assert.equal(post.publishAttemptAt, null);
    assert.equal(p.publishCalls, 1);
  });

  test('the same by pressing Publish after ten minutes: it reports published instead of posting again', async () => {
    const { ws, id } = await setup();
    platform({ onPublish: () => timeoutErr() });
    await assert.rejects(() => postService.publishNow(ws.org, ws.owner.id, id));
    await ago(id, 12);
    const p = platform({ containerStatus: 'PUBLISHED' });
    const post = await postService.publishNow(ws.org, ws.owner.id, id);
    assert.equal(post.status, 'published'); assert.equal(p.publishCalls, 0);
  });

  test('ten minutes later the container was never published: the note is cleared and Publish works again (a new post, once)', async () => {
    const { ws, id } = await setup();
    platform({ onPublish: () => timeoutErr() });
    await assert.rejects(() => postService.publishNow(ws.org, ws.owner.id, id));
    await ago(id, 11);
    platform({ containerStatus: 'FINISHED' });
    assert.equal((await reconcileMine()).not_published, 1);
    let post = await get(id);
    assert.equal(post.needsPublishCheck, false); assert.equal(post.status, 'failed'); assert.match(post.errorMessage, /did not appear on Instagram/);
    const p = platform({ onPublish: () => ({ id: 'IGPOST3' }) });
    post = await postService.publishNow(ws.org, ws.owner.id, id);
    assert.equal(post.status, 'published'); assert.equal(p.publishCalls, 1);
  });

  test('too early to ask, or the platform cannot be asked: still blocked; the person decides, either way', async () => {
    const a = await setup(); platform({ onPublish: () => timeoutErr() });
    await assert.rejects(() => postService.publishNow(a.ws.org, a.ws.owner.id, a.id));
    assert.equal((await reconcileMine()).published, 0, 'under ten minutes: not even asked');
    await ago(a.id, 20); platform({ lookupFails: true });
    assert.equal((await reconcileMine()).unknown, 1);
    await expectCheck(postService.publishNow(a.ws.org, a.ws.owner.id, a.id));
    const said = await postService.resolvePublish(a.ws.org, a.ws.owner.id, a.id, 'published');
    assert.equal(said.status, 'published'); assert.equal(said.needsPublishCheck, false); assert.equal(said.platformPostId, null);

    const b = await setup(); platform({ onPublish: () => httpErr(502) });
    await assert.rejects(() => postService.publishNow(b.ws.org, b.ws.owner.id, b.id));
    await postService.resolvePublish(b.ws.org, b.ws.owner.id, b.id, 'not_published');
    const p = platform({ onPublish: () => ({ id: 'IGPOST4' }) });
    assert.equal((await postService.publishNow(b.ws.org, b.ws.owner.id, b.id)).platformPostId, 'IGPOST4'); assert.equal(p.publishCalls, 1);
    await assert.rejects(() => postService.resolvePublish(b.ws.org, b.ws.owner.id, b.id, 'published'), (e) => e.statusCode === 400);
  });

  test('a process that died after the call went out (note written, still scheduled): the scheduler does not post it again, and later finds it published', async () => {
    const { ws, id } = await setup();
    await SocialPost.update({ publishAttemptAt: new Date(Date.now() - 2 * 60000), publishContainerId: 'CONT1', scheduledAt: new Date(Date.now() - 60000) }, { where: { id } });
    const p = platform();
    for (const post of (await postService.findDuePosts()).filter((x) => x.id === id)) await postService.autoPublishDuePost(post);
    assert.equal(p.publishCalls, 0); assert.equal(p.creates, 0);
    assert.equal((await get(id)).status, 'scheduled');
    await ago(id, 15); platform({ containerStatus: 'PUBLISHED' });
    await reconcileMine();
    assert.equal((await get(id)).status, 'published');
  });

  test('a crash and then nothing there after ten minutes: the scheduler may post it, once', async () => {
    const { id } = await setup();
    await SocialPost.update({ publishAttemptAt: new Date(Date.now() - 15 * 60000), publishContainerId: 'CONT1', scheduledAt: new Date(Date.now() - 60000) }, { where: { id } });
    platform({ containerStatus: 'FINISHED' });
    await reconcileMine();
    const p = platform({ onPublish: () => ({ id: 'IGPOST5' }) });
    for (const post of (await postService.findDuePosts()).filter((x) => x.id === id)) await postService.autoPublishDuePost(post);
    assert.equal(p.publishCalls, 1); assert.equal((await get(id)).platformPostId, 'IGPOST5');
  });

  test('manual and scheduled publish at the same moment: one call makes the post public', async () => {
    const { ws, id } = await setup();
    const p = platform({ onPublish: () => ({ id: 'IGPOST6' }) });
    const results = await Promise.allSettled([postService.publishNow(ws.org, ws.owner.id, id), postService.publishNow(ws.org, ws.owner.id, id)]);
    assert.equal(p.publishCalls, 1);
    assert.ok(results.some((r) => r.status === 'fulfilled'));
    assert.equal((await get(id)).platformPostId, 'IGPOST6');
  });

  test('while a check is pending, the post cannot be edited or deleted', async () => {
    const { ws, id } = await setup(); platform({ onPublish: () => timeoutErr() });
    await assert.rejects(() => postService.publishNow(ws.org, ws.owner.id, id));
    await expectCheck(postService.updatePost(ws.org, ws.owner.id, id, { caption: 'changed' }, []));
    await expectCheck(postService.deletePost(ws.org, ws.owner.id, id));
  });
});

describe('Facebook: the same protection', () => {
  const fbPost = async () => setup('facebook', { media_type: null, media_urls: null });
  test('timeout on the feed post: unknown; later the Page lists a post with our text, so it is published with that id', async () => {
    const { ws, id } = await fbPost(); const p = platform({ onPublish: () => timeoutErr() });
    await assert.rejects(() => postService.publishNow(ws.org, ws.owner.id, id));
    assert.equal((await get(id)).needsPublishCheck, true); assert.equal((await get(id)).publishContainerId, null);
    await expectCheck(postService.publishNow(ws.org, ws.owner.id, id));
    await ago(id, 11);
    platform({ publishedPosts: [{ id: 'PAGE_1', message: 'Something else', created_time: new Date().toISOString() }, { id: 'PAGE_2', message: 'Fresh drop today', created_time: new Date().toISOString() }] });
    await reconcileMine();
    const post = await get(id); assert.equal(post.status, 'published'); assert.equal(post.platformPostId, 'PAGE_2'); assert.equal(p.publishCalls, 1);
  });
  test('a Page post with our text from long before the attempt does not count; with nothing new the post can be tried again', async () => {
    const { ws, id } = await fbPost(); platform({ onPublish: () => timeoutErr() });
    await assert.rejects(() => postService.publishNow(ws.org, ws.owner.id, id));
    await ago(id, 30);
    platform({ publishedPosts: [{ id: 'OLD', message: 'Fresh drop today', created_time: new Date(Date.now() - 3 * 86400000).toISOString() }] });
    assert.equal((await reconcileMine()).not_published, 1);
    const p = platform({ onPublish: () => ({ id: 'FB_NEW' }) });
    assert.equal((await postService.publishNow(ws.org, ws.owner.id, id)).platformPostId, 'FB_NEW'); assert.equal(p.publishCalls, 1);
  });
});

describe('Facebook: "there" or "not there" is only said when it can be proved', () => {
  const fbPost = async (vals = {}) => setup('facebook', { media_type: null, media_urls: null, ...vals });
  const unknownPost = async (vals) => { const x = await fbPost(vals); platform({ onPublish: () => timeoutErr() }); await assert.rejects(() => postService.publishNow(x.ws.org, x.ws.owner.id, x.id)); await ago(x.id, 12); return x; };
  const iso = (minAgo) => new Date(Date.now() - minAgo * 60000).toISOString();
  // a Page whose posts come newest-first in pages of `size`, with cursors, like Graph; `failOnPage` makes that page fail
  const pagedPage = (all, { size = 50, failOnPage = null } = {}) => {
    const seen = []; platform();
    axios.get = async (url, cfg) => {
      if (!/\/published_posts$/.test(url)) return { data: { status_code: 'FINISHED' } };
      const start = Number((cfg.params && cfg.params.after) || 0); const page = start / size; seen.push(page);
      if (failOnPage === page) throw timeoutErr();
      const data = all.slice(start, start + size); const more = start + size < all.length;
      return { data: { data, ...(more ? { paging: { cursors: { after: String(start + size) }, next: 'https://graph.example.test/next' } } : {}) } };
    };
    return seen;
  };
  const decide = async (id) => { await reconcileMine(); return get(id); };

  test('a post with no caption is never matched by time alone: a person decides, whatever the Page shows', async () => {
    const { ws, id } = await unknownPost({ caption: '' });
    platform({ publishedPosts: [{ id: 'SOMEONE_ELSE', message: '', created_time: iso(2) }, { id: 'AND_THIS', message: 'Other words', created_time: iso(1) }] });
    const r = await reconcileMine(); assert.equal(r.published || 0, 0); assert.equal(r.not_published || 0, 0);
    const post = await get(id); assert.equal(post.status, 'failed'); assert.equal(post.platformPostId, null); assert.equal(post.needsPublishCheck, true);
    await expectCheck(postService.publishNow(ws.org, ws.owner.id, id));
    assert.equal((await postService.resolvePublish(ws.org, ws.owner.id, id, 'not_posted')).needsPublishCheck, false, 'the person can still decide');
  });
  test('the same caption posted twice inside the window: ambiguous, so unknown (never picks one)', async () => {
    const { id } = await unknownPost(); pagedPage([{ id: 'P2', message: 'Fresh drop today', created_time: iso(2) }, { id: 'P1', message: 'Fresh drop today', created_time: iso(5) }]);
    const post = await decide(id); assert.equal(post.status, 'failed'); assert.equal(post.platformPostId, null); assert.equal(post.needsPublishCheck, true);
  });
  test('a matching post that another of our posts already owns is not this one', async () => {
    const { ws, id } = await unknownPost();
    const other = await h.row('social_posts', { organization_id: ws.org, social_account_id: (await get(id)).socialAccountId, platform: 'facebook', caption: 'Fresh drop today', status: 'published', platform_post_id: 'OWNED_1', approval_status: 'approved' });
    pagedPage([{ id: 'OWNED_1', message: 'Fresh drop today', created_time: iso(3) }, { id: 'MINE_2', message: 'Fresh drop today', created_time: iso(2) }]);
    const post = await decide(id); assert.equal(post.status, 'published'); assert.equal(post.platformPostId, 'MINE_2'); assert.ok(other);
  });
  test('whitespace and line breaks do not hide our post', async () => {
    const { id } = await unknownPost({ caption: 'Fresh   drop\ntoday ' });
    pagedPage([{ id: 'FB_9', message: 'Fresh drop today', created_time: iso(4) }]);
    assert.equal((await decide(id)).platformPostId, 'FB_9');
  });
  test('more than 25 posts since the attempt: our post is found on a later page, not wrongly declared missing', async () => {
    const { id } = await unknownPost();
    const many = Array.from({ length: 60 }, (_, i) => ({ id: `N${i}`, message: `Other post ${i}`, created_time: iso(1 + i * 0.1) })); many.push({ id: 'OURS', message: 'Fresh drop today', created_time: iso(9) }); many.push({ id: 'OLDER', message: 'Last week', created_time: iso(60 * 24) });
    const seen = pagedPage(many, { size: 25 }); const post = await decide(id);
    assert.equal(post.platformPostId, 'OURS'); assert.equal(post.status, 'published'); assert.ok(seen.length >= 3, `read several pages: ${seen}`);
  });
  test('the window is read to its end before "not there" is said; reading stops once a post older than the window shows up', async () => {
    const { id } = await unknownPost();
    const recent = Array.from({ length: 30 }, (_, i) => ({ id: `R${i}`, message: `Other ${i}`, created_time: iso(1 + i * 0.1) })); const old = Array.from({ length: 100 }, (_, i) => ({ id: `O${i}`, message: `Old ${i}`, created_time: iso(600 + i) }));
    const seen = pagedPage([...recent, ...old], { size: 25 }); const r = await reconcileMine(); assert.equal(r.not_published, 1);
    assert.equal((await get(id)).needsPublishCheck, false); assert.ok(seen.length <= 3, `did not read the whole Page: ${seen}`);
  });
  test('a page that fails to load, or a window too big to read, is unknown: never "not there", so nothing is posted twice', async () => {
    const a = await unknownPost(); const many = Array.from({ length: 60 }, (_, i) => ({ id: `N${i}`, message: `Other ${i}`, created_time: iso(1 + i * 0.01) }));
    pagedPage(many, { size: 25, failOnPage: 1 }); const pa = await decide(a.id); assert.equal(pa.needsPublishCheck, true); assert.equal(pa.platformPostId, null);
    await expectCheck(postService.publishNow(a.ws.org, a.ws.owner.id, a.id));
    const b = await unknownPost(); const huge = Array.from({ length: 450 }, (_, i) => ({ id: `H${i}`, message: `Other ${i}`, created_time: iso(1 + i * 0.001) }));
    pagedPage(huge, { size: 50 }); const pb = await decide(b.id); assert.equal(pb.needsPublishCheck, true, 'could not prove it either way');
  });
});

describe('the resolve endpoint', () => {
  test('editors can answer, viewers and other workspaces cannot, and the answer must be one of the two', async () => {
    const { ws, id } = await setup(); platform({ onPublish: () => timeoutErr() });
    await assert.rejects(() => postService.publishNow(ws.org, ws.owner.id, id));
    const path = `/organizations/${ws.org}/social-posts/${id}/resolve-publish`;
    const viewer = await ws.withRole('viewer'); const other = await h.makeWorkspace(); madeOrgs.push(other.org);
    const bad = await srv.call('POST', path, { token: ws.owner.token, body: { outcome: 'maybe' } });
    assert.equal(bad.status, 422);
    assert.equal((await srv.call('POST', path, { token: viewer.token, body: { outcome: 'published' } })).status, 403);
    assert.equal((await srv.call('POST', path, { body: { outcome: 'published' } })).status, 401);
    assert.equal((await srv.call('POST', path, { token: other.owner.token, body: { outcome: 'published' } })).status, 404);
    const ok = await srv.call('POST', path, { token: ws.owner.token, body: { outcome: 'not_published' } });
    assert.equal(ok.status, 200); assert.equal(ok.json.data.post.needsPublishCheck, false);
    const list = await srv.call('GET', `/organizations/${ws.org}/social-posts`, { token: ws.owner.token });
    assert.equal(list.json.data.posts.find((x) => x.id === id).needsPublishCheck, false);
  });
});
