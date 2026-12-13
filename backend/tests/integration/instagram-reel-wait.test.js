const h = require('../helpers/db');
const { test, describe, after, afterEach, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const axios = require('axios');
const instagram = require('../../src/services/social/platforms/instagram');

after(async () => { await h.sequelize.close(); });
const real = { post: axios.post, get: axios.get };
const savedWait = { ...instagram.wait };
afterEach(() => { axios.post = real.post; axios.get = real.get; Object.assign(instagram.wait, savedWait); });
beforeEach(() => { Object.assign(instagram.wait, { deadlineMs: 400, firstDelayMs: 5, maxDelayMs: 10 }); });

const account = { connectionMethod: 'facebook_login', platformAccountId: '1789' };
const reel = { mediaType: 'video', mediaUrls: ['https://cdn.example.com/r.mp4'], caption: 'hi' };
const carousel = { mediaType: 'image', mediaUrls: ['https://cdn.example.com/1.jpg', 'https://cdn.example.com/2.jpg'], caption: 'hi' };

// a fake Instagram: `statuses` is what the container check answers, one entry per check (the last one repeats); an Error entry is thrown
const fakeInstagram = (statuses) => {
  const log = []; let checks = 0; let n = 0;
  axios.post = async (url, body, cfg) => {
    if (url.endsWith('/media_publish')) { log.push('publish'); return { data: { id: 'POST1' } }; }
    log.push('create'); n += 1; return { data: { id: `C${n}` } };
  };
  axios.get = async (url, cfg) => {
    checks += 1; log.push('check'); assert.match(cfg.params.fields, /status_code/);
    const s = statuses[Math.min(checks - 1, statuses.length - 1)];
    if (s instanceof Error) throw s;
    return { data: s };
  };
  return { log, checks: () => checks };
};
const httpErr = (status, message = 'x') => Object.assign(new Error(message), { response: { status, data: { error: { message } } } });

describe('Instagram Reels wait for processing before publishing', () => {
  test('IN_PROGRESS then FINISHED: publishes only after the container is ready', async () => {
    const f = fakeInstagram([{ status_code: 'IN_PROGRESS' }, { status_code: 'IN_PROGRESS' }, { status_code: 'FINISHED' }]);
    assert.equal(await instagram.publish(reel, account, 'tok'), 'POST1');
    assert.deepEqual(f.log, ['create', 'check', 'check', 'check', 'publish']);
  });

  test('already FINISHED on the first check: one check, then publish', async () => {
    const f = fakeInstagram([{ status_code: 'FINISHED' }]);
    await instagram.publish(reel, account, 'tok');
    assert.deepEqual(f.log, ['create', 'check', 'publish']);
  });

  test('ERROR is final: nothing is published and Instagram\'s own explanation is passed on', async () => {
    const f = fakeInstagram([{ status_code: 'IN_PROGRESS' }, { status_code: 'ERROR', status: 'Error: Video codec not supported' }]);
    await assert.rejects(() => instagram.publish(reel, account, 'tok'), (e) => e.code === 'MEDIA_PROCESSING_FAILED' && /could not process the video: Error: Video codec not supported/.test(e.message));
    assert.ok(!f.log.includes('publish'));
  });

  test('EXPIRED is final too and says so', async () => {
    const f = fakeInstagram([{ status_code: 'EXPIRED' }]);
    await assert.rejects(() => instagram.publish(reel, account, 'tok'), (e) => e.code === 'MEDIA_PROCESSING_FAILED' && /expired/.test(e.message));
    assert.ok(!f.log.includes('publish'));
  });

  test('still IN_PROGRESS at the deadline: not published, a "try again" message, and the checks stop', async () => {
    const f = fakeInstagram([{ status_code: 'IN_PROGRESS' }]);
    await assert.rejects(() => instagram.publish(reel, account, 'tok'), (e) => e.code === 'MEDIA_STILL_PROCESSING' && /still processing.*Try Publish again/.test(e.message));
    assert.ok(!f.log.includes('publish'));
    assert.ok(f.checks() >= 3 && f.checks() < 80, `bounded number of checks (${f.checks()})`);
  });

  test('a server hiccup or timeout on the check is retried, not fatal', async () => {
    const f = fakeInstagram([httpErr(503), Object.assign(new Error('timeout of 15000ms exceeded'), { code: 'ECONNABORTED' }), httpErr(429), { status_code: 'FINISHED' }]);
    assert.equal(await instagram.publish(reel, account, 'tok'), 'POST1');
    assert.equal(f.checks(), 4);
  });

  test('a real refusal (expired token) is not waited out and keeps its Meta error for revoked-token detection', async () => {
    const f = fakeInstagram([httpErr(400, 'Error validating access token')]);
    await assert.rejects(() => instagram.publish(reel, account, 'tok'), (e) => e.response && e.response.status === 400);
    assert.equal(f.checks(), 1); assert.ok(!f.log.includes('publish'));
  });

  test('a carousel waits for its parent container the same way; a single image does not check at all', async () => {
    const f = fakeInstagram([{ status_code: 'IN_PROGRESS' }, { status_code: 'FINISHED' }]);
    await instagram.publish(carousel, account, 'tok');
    assert.deepEqual(f.log, ['create', 'create', 'create', 'check', 'check', 'publish']);
    const g = fakeInstagram([{ status_code: 'FINISHED' }]);
    await instagram.publish({ mediaType: 'image', mediaUrls: ['https://cdn.example.com/1.jpg'], caption: 'x' }, account, 'tok');
    assert.deepEqual(g.log, ['create', 'publish']);
  });

  test('through the app: a Reel still processing at the deadline leaves the post failed with that message, and publishing it again later works', async () => {
    const postService = require('../../src/services/socialPost.service');
    const { SocialPost } = require('../../src/models');
    const { encrypt } = require('../../src/utils/tokenEncryption.util');
    const ws = await h.makeWorkspace();
    const accId = await h.row('social_accounts', { organization_id: ws.org, platform: 'instagram', platform_account_id: `IG${h.unique()}`, account_name: 'x', access_token: encrypt('IG-TOKEN'), connected_by_user_id: ws.owner.id, status: 'connected', connection_method: 'instagram_login' });
    const postId = await h.row('social_posts', { organization_id: ws.org, social_account_id: accId, platform: 'instagram', caption: 'reel', media_type: 'video', media_urls: JSON.stringify(['https://cdn.example.com/r.mp4']), status: 'scheduled', approval_status: 'approved', created_by_user_id: ws.owner.id });
    const f = fakeInstagram([{ status_code: 'IN_PROGRESS' }]);
    console.error = () => {};
    await assert.rejects(() => postService.publishNow(ws.org, ws.owner.id, postId), (e) => e.statusCode === 502 && /still processing/.test(e.message));
    let post = await SocialPost.findByPk(postId);
    assert.equal(post.status, 'failed'); assert.match(post.errorMessage, /still processing/); assert.ok(!f.log.includes('publish'));
    const g = fakeInstagram([{ status_code: 'FINISHED' }]);
    await postService.publishNow(ws.org, ws.owner.id, postId);
    post = await SocialPost.findByPk(postId);
    assert.equal(post.status, 'published'); assert.equal(post.platformPostId, 'POST1'); assert.equal(g.log.filter((x) => x === 'publish').length, 1);
  });
});
