// "Post this carousel": one request makes a post for each chosen account, approves it, and either publishes at once or leaves it scheduled. No network: the platform calls are stubbed.
const h = require('../helpers/db');
const { start } = require('../helpers/http');
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const axios = require('axios');
const { encrypt } = require('../../src/utils/tokenEncryption.util');
const { SocialPost, Carousel } = h.models;

let api;
before(async () => { api = await start(); });
const orgs = [];
after(async () => { await SocialPost.destroy({ where: { organizationId: orgs } }); await Carousel.destroy({ where: { organizationId: orgs } }); await api.close(); await h.sequelize.close(); });

const world = async (slides = 4, over = {}) => {
  const ws = await h.makeWorkspace(); orgs.push(ws.org);
  const acct = (platform, vals = {}) => h.row('social_accounts', { organization_id: ws.org, platform, platform_account_id: `P${h.unique()}`, account_name: `${platform}_acct`, access_token: encrypt('T'), connected_by_user_id: ws.owner.id, status: 'connected', ...vals });
  const ig = await acct('instagram'); const fb = await acct('facebook');
  const car = await Carousel.create({ organizationId: ws.org, topic: 'Five tips', status: 'completed', coverImageUrl: 'https://img.example.test/c0.png', slides: Array.from({ length: slides - 1 }, (_, i) => ({ imageUrl: `https://img.example.test/c${i + 1}.png` })), ...over });
  await h.passImages(ws.org, 'carousel', car.id);
  return { ws, ig, fb, acct, car };
};
const publish = (w, body, token = w.ws.owner.token) => api.call('POST', `/organizations/${w.ws.org}/social-posts/publish-source`, { token, body: { sourceType: 'carousel', sourceId: w.car.id, ...body } });
const stubMeta = async (fn) => {
  const real = { post: axios.post, get: axios.get, log: console.log }; const sent = [];
  axios.post = async (url, body, cfg = {}) => { sent.push({ url: String(url), params: cfg.params || body }); return { data: { id: /media_publish|\/feed$/.test(url) ? `POST_${sent.length}` : `OBJ_${sent.length}` } }; };
  axios.get = async () => ({ data: { status_code: 'FINISHED' } }); console.log = () => {};
  try { await fn(sent); } finally { axios.post = real.post; axios.get = real.get; console.log = real.log; }
  return sent;
};
const future = (h2 = 5) => new Date(Date.now() + h2 * 3600e3).toISOString();

describe('post a carousel to chosen accounts', () => {
  test('now: one post per account, approved, published as a real carousel with every slide in order', async () => {
    const w = await world(4); let r;
    const sent = await stubMeta(async () => { r = await publish(w, { accountIds: [w.ig, w.fb], caption: 'Read on' }); });
    assert.equal(r.status, 201, r.text); const out = r.json.data.results;
    assert.deepEqual(out.map((x) => x.outcome).sort(), ['published', 'published']); assert.equal(r.json.data.slides, 4);
    const posts = await SocialPost.findAll({ where: { organizationId: w.ws.org } });
    assert.equal(posts.length, 2); for (const p of posts) { assert.equal(p.status, 'published'); assert.equal(p.approvalStatus, 'approved'); assert.equal(p.mediaUrls.length, 4); assert.equal(p.caption, 'Read on'); assert.equal(p.mediaUrls[0], 'https://img.example.test/c0.png'); }
    const items = sent.filter((x) => x.params && x.params.is_carousel_item); assert.deepEqual(items.map((x) => x.params.image_url), ['https://img.example.test/c0.png', 'https://img.example.test/c1.png', 'https://img.example.test/c2.png', 'https://img.example.test/c3.png'], 'Instagram got the slides in order');
    assert.ok(sent.some((x) => x.params && x.params.media_type === 'CAROUSEL' && x.params.caption === 'Read on'));
    assert.ok(sent.some((x) => /facebook|\/photos$/.test(x.url) || /\/photos$/.test(x.url)), 'Facebook got its photos');
  });

  test('at a time: scheduled and approved, nothing sent to the platform yet, and it is due when its time comes', async () => {
    const w = await world(3); let r;
    const sent = await stubMeta(async () => { r = await publish(w, { accountIds: [w.ig], caption: 'later', scheduledAt: future() }); });
    assert.equal(r.status, 201, r.text); assert.equal(r.json.data.results[0].outcome, 'scheduled');
    const p = await SocialPost.findOne({ where: { organizationId: w.ws.org } }); assert.equal(p.status, 'scheduled'); assert.equal(p.approvalStatus, 'approved'); assert.equal(sent.length, 0, 'nothing was sent yet');
    const svc = require('../../src/services/socialPost.service'); await SocialPost.update({ scheduledAt: new Date(Date.now() - 60000) }, { where: { id: p.id } });
    assert.ok((await svc.findDuePosts()).some((x) => x.id === p.id), 'the scheduler will pick it up');
  });

  test('a time that has passed is refused and nothing is made', async () => {
    const w = await world(3); const r = await publish(w, { accountIds: [w.ig], scheduledAt: new Date(Date.now() - 3600e3).toISOString() });
    assert.equal(r.status, 422); assert.equal(r.json.error.code, 'SCHEDULE_IN_PAST'); assert.equal(await SocialPost.count({ where: { organizationId: w.ws.org } }), 0);
  });

  test('no account chosen, an account from another workspace, an unfinished carousel and a carousel of someone else', async () => {
    const w = await world(3); const other = await world(3);
    let r = await publish(w, { accountIds: [] }); assert.equal(r.status, 422);
    r = await publish(w, { accountIds: [other.ig] }); assert.equal(r.status, 404);
    const pending = await Carousel.create({ organizationId: w.ws.org, topic: 'Not ready yet', status: 'pending' });
    r = await api.call('POST', `/organizations/${w.ws.org}/social-posts/publish-source`, { token: w.ws.owner.token, body: { sourceType: 'carousel', sourceId: pending.id, accountIds: [w.ig] } }); assert.equal(r.status, 400); assert.match(r.json.error.message, /no completed slides/);
    r = await api.call('POST', `/organizations/${w.ws.org}/social-posts/publish-source`, { token: w.ws.owner.token, body: { sourceType: 'carousel', sourceId: other.car.id, accountIds: [w.ig] } }); assert.equal(r.status, 404);
    assert.equal(await SocialPost.count({ where: { organizationId: w.ws.org } }), 0);
  });

  test('viewers cannot post; non-members get 404', async () => {
    const w = await world(3); const viewer = await w.ws.withRole('viewer'); const stranger = await h.makeUser();
    assert.equal((await publish(w, { accountIds: [w.ig] }, viewer.token)).status, 403);
    assert.equal((await publish(w, { accountIds: [w.ig] }, stranger.token)).status, 404);
  });

  test('more than 10 slides cannot go to Instagram (said before anything is made), but can go to Facebook', async () => {
    const w = await world(12); let r = await publish(w, { accountIds: [w.ig, w.fb] });
    assert.equal(r.status, 422); assert.equal(r.json.error.code, 'TOO_MANY_SLIDES'); assert.equal(await SocialPost.count({ where: { organizationId: w.ws.org } }), 0);
    await stubMeta(async () => { r = await publish(w, { accountIds: [w.fb] }); }); assert.equal(r.status, 201, r.text); assert.equal(r.json.data.results[0].outcome, 'published');
  });

  test('one account failing does not stop the other; the failed post is kept for another try, and a disconnected account is said so', async () => {
    const w = await world(3); const dead = await w.acct('facebook', { status: 'expired', account_name: 'old_page' }); let r;
    const real = { post: axios.post, get: axios.get, log: console.log }; console.log = () => {};
    axios.post = async (url, body, cfg = {}) => { if (/media_publish/.test(url)) { const e = new Error('Request failed'); e.response = { status: 400, data: { error: { message: 'Instagram said no' } } }; throw e; } return { data: { id: 'X' } }; };
    axios.get = async () => ({ data: { status_code: 'FINISHED' } });
    try { r = await publish(w, { accountIds: [w.ig, dead] }); } finally { axios.post = real.post; axios.get = real.get; console.log = real.log; }
    assert.equal(r.status, 201, r.text); const by = Object.fromEntries(r.json.data.results.map((x) => [x.accountId, x]));
    assert.equal(by[w.ig].outcome, 'failed'); assert.ok(by[w.ig].postId && by[w.ig].kept, 'the post was kept'); assert.match(by[w.ig].message, /Publishing failed/);
    assert.equal(by[dead].outcome, 'failed'); assert.match(by[dead].message, /not connected/); assert.equal(by[dead].postId, undefined);
    const kept = await SocialPost.findByPk(by[w.ig].postId); assert.equal(kept.status, 'failed'); assert.equal(kept.approvalStatus, 'approved');
  });
});

describe('post a video', () => {
  test('a finished video goes to Instagram as a Reel and to Facebook as a video, once each; an unfinished one is refused', async () => {
    const w = await world(2); const done = await h.models.Video.create({ organizationId: w.ws.org, status: 'completed', videoUrl: 'https://img.example.test/v.mp4', topic: 'v' }); const pend = await h.models.Video.create({ organizationId: w.ws.org, status: 'pending', topic: 'p' });
    let r; const sent = await stubMeta(async () => { r = await api.call('POST', `/organizations/${w.ws.org}/social-posts/publish-source`, { token: w.ws.owner.token, body: { sourceType: 'video', sourceId: done.id, accountIds: [w.ig, w.fb], caption: 'watch' } }); });
    assert.equal(r.status, 201, r.text); assert.deepEqual(r.json.data.results.map((x) => x.outcome).sort(), ['published', 'published']);
    assert.ok(sent.some((x) => x.params && x.params.media_type === 'REELS' && x.params.video_url === 'https://img.example.test/v.mp4'), 'Instagram got a Reel');
    assert.ok(sent.some((x) => x.params && (x.params.file_url === 'https://img.example.test/v.mp4')), 'Facebook got the video');
    const posts = await SocialPost.findAll({ where: { organizationId: w.ws.org } }); assert.ok(posts.every((p) => p.mediaType === 'video' && p.mediaUrls.length === 1));
    r = await api.call('POST', `/organizations/${w.ws.org}/social-posts/publish-source`, { token: w.ws.owner.token, body: { sourceType: 'video', sourceId: pend.id, accountIds: [w.ig] } }); assert.equal(r.status, 400); assert.match(r.json.error.message, /not finished/);
    await h.models.Video.destroy({ where: { organizationId: w.ws.org } });
  });
});
