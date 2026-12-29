// "Confirm & schedule": the posts go out at the planned clock time in the BUSINESS's time zone (not the server's), an approval by a person is an approval, a post that needs a
// review is not auto-approved, and a post whose video is still being made waits for it. No network.
const h = require('../helpers/db');
const { start } = require('../helpers/http');
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const batches = require('../../src/services/contentBatch.service');
const tzs = require('../../src/services/businessTimezone.service');
const tz = require('../../src/utils/timezone.util');
const { encrypt } = require('../../src/utils/tokenEncryption.util');
// a year that is always ahead of now: scheduling refuses days that are already over
const Y = new Date().getUTCFullYear() + 1;
const { SocialPost, ContentBatchItem, Organization } = h.models;

let api;
before(async () => { api = await start(); });
const madeOrgs = [];
// The posts these tests schedule are in the past by now; take them out so no other test's "everything due" sweep picks them up.
after(async () => { await SocialPost.destroy({ where: { organizationId: madeOrgs } }); await api.close(); await h.sequelize.close(); });

let seq = 0;
// a finished batch with one ready post per spec: { date, bestTime, needsReview, pendingVideo, noAsset, captionStatus }
const world = async (specs, orgVals = {}) => {
  const ws = await h.makeWorkspace(orgVals); madeOrgs.push(ws.org);
  const acct = await h.row('social_accounts', { organization_id: ws.org, platform: 'instagram', platform_account_id: `A${h.unique()}`, account_name: 'x', access_token: encrypt('T'), connected_by_user_id: ws.owner.id });
  const batchId = await h.row('content_batches', { organization_id: ws.org, created_by_user_id: ws.owner.id, requested_count: specs.length, platforms: JSON.stringify(['instagram']), start_date: '2026-11-01', status: 'ready' });
  const items = [];
  for (const sp of specs) {
    const entry = await h.row('calendar_entries', { organization_id: ws.org, scheduled_date: sp.date, platform: 'instagram', format: 'image', topic: `T${++seq}`, best_time: sp.bestTime || null, approval_status: 'pending', source: 'ai_generated' });
    const creative = sp.noAsset ? null : await h.row('creatives', { organization_id: ws.org, creative_type: 'social_post', prompt: 'p', aspect_ratio: '1:1', status: 'completed', image_url: 'https://img.example.test/c.png', quality: JSON.stringify(h.PASSED_QUALITY) });
    const video = sp.pendingVideo ? await h.row('videos', { organization_id: ws.org, status: 'pending', video_style: 'cinematic', generation_method: 'ai_reel', title: 'v', created_by_user_id: ws.owner.id }).catch(() => null) : null;
    const id = await h.row('content_batch_items', { batch_id: batchId, organization_id: ws.org, calendar_entry_id: entry, creative_id: creative, pending_video_id: video, status: 'ready', needs_review: sp.needsReview ? 1 : 0 });
    await h.row('captions', { organization_id: ws.org, platform: 'instagram', text: 'Caption for the day', content_batch_item_id: id, quality_status: sp.captionStatus || 'passed' });
    items.push(id);
  }
  return { ws, acct, batchId, items };
};
const schedule = (w, token = w.ws.owner.token) => api.call('POST', `/organizations/${w.ws.org}/content-batches/${w.batchId}/auto-schedule`, { token, body: { accountsByPlatform: { instagram: w.acct } } });
const postFor = async (w, i) => SocialPost.findOne({ where: { organizationId: w.ws.org, calendarEntryId: (await ContentBatchItem.findByPk(w.items[i])).calendarEntryId } });
const setZone = (w, zone) => Organization.update({ timezone: zone }, { where: { id: w.ws.org } });

describe('the image quality gate', () => {
  test('approving one item or scheduling the whole batch creates no post for an unreviewed picture', async () => {
    const w = await world([{ date: `${Y}-12-20`, bestTime: '9:00 AM' }]); await setZone(w, 'Asia/Kolkata');
    const item = await ContentBatchItem.findByPk(w.items[0]);
    await h.models.Creative.update({ quality: null }, { where: { id: item.creativeId } });
    const one = await api.call('POST', `/organizations/${w.ws.org}/content-batch-items/${item.id}/approve`, { token: w.ws.owner.token, body: { accountsByPlatform: { instagram: w.acct } } });
    assert.equal(one.status, 422, one.text); assert.equal(one.json.error.code, 'ASSET_NOT_APPROVED');
    const all = await schedule(w); assert.equal(all.status, 200, all.text);
    assert.match(JSON.stringify(all.json.data), /image quality check/);
    assert.equal(await SocialPost.count({ where: { organizationId: w.ws.org } }), 0);
  });
});

describe('the clock time means the business\'s time zone', () => {
  test('9:00 AM planned for an Asia/Kolkata business is 03:30 UTC, whatever zone the server runs in', async () => {
    const w = await world([{ date: `${Y}-12-20`, bestTime: '9:00 AM' }]); await setZone(w, 'Asia/Kolkata');
    const r = await schedule(w); assert.equal(r.status, 200, r.text);
    const p = await postFor(w, 0); assert.equal(new Date(p.scheduledAt).toISOString(), `${Y}-12-20T03:30:00.000Z`);
    assert.equal(r.json.data.scheduled[0].localTime, `${Y}-12-20 09:00`); assert.equal(r.json.data.timezone, 'Asia/Kolkata');
  });
  test('the same plan for America/Los_Angeles, UTC and Europe/London (winter and summer time)', async () => {
    const cases = [['America/Los_Angeles', `${Y}-12-02`, '7:30pm', `${Y}-12-03T03:30:00.000Z`], ['America/Los_Angeles', `${Y}-07-01`, '9am', `${Y}-07-01T16:00:00.000Z`], ['UTC', `${Y}-12-20`, '9:00', `${Y}-12-20T09:00:00.000Z`], ['Europe/London', `${Y}-07-01`, '9am', `${Y}-07-01T08:00:00.000Z`], ['Europe/London', `${Y}-12-01`, '9am', `${Y}-12-01T09:00:00.000Z`]];
    for (const [zone, date, bestTime, want] of cases) {
      const w = await world([{ date, bestTime }]); await setZone(w, zone); assert.equal((await schedule(w)).status, 200, zone);
      assert.equal(new Date((await postFor(w, 0)).scheduledAt).toISOString(), want, `${zone} ${date} ${bestTime}`);
    }
  });
  test('across a daylight-saving change: the clock time holds on both sides, and a time that does not exist moves forward', () => {
    assert.equal(tz.zonedToUtc('2026-11-01', 9, 0, 'America/Los_Angeles').toISOString(), '2026-11-01T17:00:00.000Z', 'the day the clocks go back: 9am is PST');
    assert.equal(tz.zonedToUtc('2026-10-31', 9, 0, 'America/Los_Angeles').toISOString(), '2026-10-31T16:00:00.000Z', 'the day before: PDT');
    assert.equal(tz.zonedToUtc('2026-03-08', 9, 0, 'America/New_York').toISOString(), '2026-03-08T13:00:00.000Z');
    assert.equal(tz.zonedToUtc('2026-03-08', 2, 30, 'America/New_York').toISOString(), '2026-03-08T07:30:00.000Z', '02:30 does not exist: 03:30 EDT');
    assert.equal(tz.zonedToUtc('2026-11-01', 1, 30, 'America/New_York').toISOString(), '2026-11-01T05:30:00.000Z', '01:30 happens twice: the first');
    assert.equal(tz.zonedToUtc('2026-03-29', 1, 30, 'Europe/London').toISOString(), '2026-03-29T01:30:00.000Z');
    assert.equal(tz.zonedToUtc('2026-12-13', 12, 0, 'Australia/Lord_Howe').toISOString(), '2026-12-13T01:00:00.000Z', 'a half-hour daylight shift (+11:00 in summer)');
    assert.equal(tz.formatInZone(new Date('2026-12-20T03:30:00Z'), 'Asia/Kolkata'), '2026-12-20 09:00');
  });
  test('it does not depend on the server\'s own zone: the same answer under TZ=America/Los_Angeles and TZ=Asia/Tokyo', () => {
    const { execFileSync } = require('child_process'); const path = require('path');
    const code = `console.log(require(${JSON.stringify(path.join(__dirname, '../../src/utils/timezone.util'))}).zonedToUtc('2026-12-20', 9, 0, 'Asia/Kolkata').toISOString())`;
    for (const zone of ['America/Los_Angeles', 'Asia/Tokyo', 'UTC']) assert.equal(execFileSync(process.execPath, ['-e', code], { env: { ...process.env, TZ: zone } }).toString().trim(), '2026-12-20T03:30:00.000Z', zone);
  });
  test('bad input is refused, not guessed', () => {
    assert.throws(() => tz.zonedToUtc('2026-02-30', 9, 0, 'UTC'), /calendar date/); assert.throws(() => tz.zonedToUtc('2026-12-20', 9, 0, 'Mars/Olympus'), /time zone/);
    assert.equal(tz.isValidZone('Asia/Kolkata'), true); assert.equal(tz.isValidZone('Mars/Olympus'), false); assert.equal(tz.isValidZone(''), false); assert.equal(tz.isValidZone(null), false); assert.equal(tz.isValidZone('Asia/Kolkata; DROP'), false);
  });
});

describe('which zone is used', () => {
  test('the business\'s own setting wins; then the ad account\'s zone; then a country with a single zone; otherwise scheduling asks', async () => {
    const w = await world([{ date: `${Y}-12-20`, bestTime: '9am' }], { country: 'United States' });
    await Organization.update({ timezone: null }, { where: { id: w.ws.org } });
    assert.equal(await tzs.resolve(w.ws.org), null);
    const r0 = await schedule(w); assert.equal(r0.status, 422); assert.equal(r0.json.error.code, 'TIMEZONE_REQUIRED'); assert.match(r0.json.error.message, /business time zone/);
    assert.equal(await SocialPost.count({ where: { organizationId: w.ws.org } }), 0, 'nothing was scheduled on a guess');
    await h.row('meta_ad_accounts', { organization_id: w.ws.org, connected_by_user_id: w.ws.owner.id, meta_ad_account_id: `act_${h.unique()}`, name: 'A', access_token: encrypt('t'), status: 'connected', timezone_name: 'America/Chicago', currency: 'USD' });
    assert.deepEqual(await tzs.resolve(w.ws.org), { zone: 'America/Chicago', source: 'meta_ad_account' });
    await setZone(w, 'America/Denver'); assert.deepEqual(await tzs.resolve(w.ws.org), { zone: 'America/Denver', source: 'business' });
    const india = await world([], { country: 'India' }); await Organization.update({ timezone: null }, { where: { id: india.ws.org } });
    assert.deepEqual(await tzs.resolve(india.ws.org), { zone: 'Asia/Kolkata', source: 'country' });
    assert.equal(tzs.zoneForCountry('United States'), null); assert.equal(tzs.zoneForCountry('Canada'), null);
  });
  test('a made-up or malformed zone is refused when it is saved, and the business can set it through the normal details call', async () => {
    const w = await world([]);
    const bad = await api.call('PATCH', `/organizations/${w.ws.org}`, { token: w.ws.owner.token, body: { timezone: 'Mars/Olympus' } }); assert.equal(bad.status, 422); assert.match(bad.json.error.message, /real time zone/);
    const ok = await api.call('PATCH', `/organizations/${w.ws.org}`, { token: w.ws.owner.token, body: { timezone: 'Asia/Kolkata' } }); assert.equal(ok.status, 200); assert.equal(ok.json.data.organization.timezone, 'Asia/Kolkata');
    const cleared = await api.call('PATCH', `/organizations/${w.ws.org}`, { token: w.ws.owner.token, body: { timezone: null } }); assert.equal(cleared.status, 200);
  });
});

describe('approval and review', () => {
  test('a post scheduled from the batch is approved (a person confirmed it), so it will go out; its plan entry is approved too', async () => {
    const w = await world([{ date: `${Y}-12-20`, bestTime: '10am' }]); await setZone(w, 'UTC');
    const r = await schedule(w); assert.equal(r.status, 200); assert.equal(r.json.data.scheduled[0].approved, true);
    const p = await postFor(w, 0); assert.equal(p.approvalStatus, 'approved'); assert.equal(p.status, 'scheduled');
    assert.equal((await h.models.CalendarEntry.findByPk((await ContentBatchItem.findByPk(w.items[0])).calendarEntryId)).approvalStatus, 'approved');
    assert.equal((await ContentBatchItem.findByPk(w.items[0])).status, 'scheduled');
  });
  test('a post that needs a review is NOT scheduled with the rest; approving it on its own works and approves it', async () => {
    const w = await world([{ date: `${Y}-12-20`, bestTime: '10am' }, { date: `${Y}-12-21`, bestTime: '10am', needsReview: true }]); await setZone(w, 'UTC');
    const r = await schedule(w); assert.equal(r.json.data.scheduled.length, 1); assert.equal(r.json.data.skipped.length, 1); assert.match(r.json.data.skipped[0].reason, /needs your review first/);
    assert.equal(await postFor(w, 1), null);
    const one = await api.call('POST', `/organizations/${w.ws.org}/content-batch-items/${w.items[1]}/approve`, { token: w.ws.owner.token, body: { scheduledAt: new Date(Date.now() + 86400000).toISOString(), accountsByPlatform: { instagram: w.acct } } });
    assert.equal(one.status, 200, one.text); assert.equal((await postFor(w, 1)).approvalStatus, 'approved', 'the person looked at it and approved it');
  });
  test('a caption that failed the quality check still blocks scheduling, and a viewer cannot schedule or approve', async () => {
    const w = await world([{ date: `${Y}-12-20`, bestTime: '10am', captionStatus: 'failed' }]); await setZone(w, 'UTC');
    await h.models.Caption.update({ text: 'Only today: 50% off every bag.' }, { where: { content_batch_item_id: w.items[0] } }); // a promise nobody backed
    const r = await schedule(w); assert.equal(r.json.data.scheduled.length, 0); assert.match(r.json.data.skipped[0].reason, /instagram caption cannot be scheduled yet/);
    assert.equal(await postFor(w, 0), null);
    const viewer = await w.ws.withRole('viewer'); assert.equal((await schedule(w, viewer.token)).status, 403);
  });
  test('an item without a usable picture or video is skipped with its reason; one already scheduled is left alone', async () => {
    const w = await world([{ date: `${Y}-12-20`, bestTime: '10am', noAsset: true }, { date: `${Y}-12-21`, bestTime: '10am' }]); await setZone(w, 'UTC');
    assert.equal((await schedule(w)).json.data.scheduled.length, 1); const again = await schedule(w);
    assert.equal(again.json.data.scheduled.length, 0); assert.equal(await SocialPost.count({ where: { organizationId: w.ws.org } }), 1, 'no second post for the day already scheduled');
  });
});

describe('a post whose video is still being made', () => {
  test('is skipped by the batch with that reason, cannot be approved on its own, and schedules once the video is delivered', async () => {
    const w = await world([{ date: `${Y}-12-20`, bestTime: '10am', noAsset: true, pendingVideo: true }, { date: `${Y}-12-21`, bestTime: '10am' }]); await setZone(w, 'UTC');
    const item = await ContentBatchItem.findByPk(w.items[0]); assert.ok(item.pendingVideoId, 'the test post really waits for a video');
    const r = await schedule(w); assert.equal(r.json.data.scheduled.length, 1); assert.match(r.json.data.skipped[0].reason, /video for this day is still being made/);
    const one = await api.call('POST', `/organizations/${w.ws.org}/content-batch-items/${w.items[0]}/approve`, { token: w.ws.owner.token, body: { scheduledAt: new Date(Date.now() + 86400000).toISOString(), accountsByPlatform: { instagram: w.acct } } });
    assert.equal(one.status, 409); assert.equal(one.json.error.code, 'VIDEO_PENDING');
    await h.models.Video.update({ status: 'completed', videoUrl: 'https://files.example.test/v.mp4' }, { where: { id: item.pendingVideoId } });
    const later = await schedule(w); assert.equal(later.json.data.scheduled.length, 1, JSON.stringify(later.json.data.skipped));
    const p = await postFor(w, 0); assert.equal(p.mediaType, 'video'); assert.equal(p.approvalStatus, 'approved');
  });
});

describe('a day that is already over is never sent late', () => {
  test('auto-schedule skips a day whose time has passed, says why, and still schedules the rest; nothing is posted', async () => {
    const w = await world([{ date: '2026-01-05', bestTime: '9am' }, { date: `${Y}-12-20`, bestTime: '9am' }]); await setZone(w, 'UTC');
    const r = await schedule(w); assert.equal(r.status, 200, r.text);
    assert.equal(r.json.data.scheduled.length, 1); assert.equal(r.json.data.skipped.length, 1);
    assert.match(r.json.data.skipped[0].reason, /already passed/);
    assert.equal(await postFor(w, 0), null, 'no post for the day that is over'); assert.ok(await postFor(w, 1));
    assert.equal((await ContentBatchItem.findByPk(w.items[0])).status, 'ready', 'the day stays ready so it can be moved');
  });
  test('scheduling one day for a time that has passed is refused (422), a time just now is allowed', async () => {
    const w = await world([{ date: `${Y}-12-20`, bestTime: '9am' }]);
    const call = (at) => api.call('POST', `/organizations/${w.ws.org}/content-batch-items/${w.items[0]}/approve`, { token: w.ws.owner.token, body: { scheduledAt: at, accountsByPlatform: { instagram: w.acct } } });
    const old = await call(new Date(Date.now() - 3600 * 1000).toISOString()); assert.equal(old.status, 422, old.text); assert.equal(old.json.error.code, 'SCHEDULE_IN_PAST');
    assert.equal(await SocialPost.count({ where: { organizationId: w.ws.org } }), 0);
    const ok = await call(new Date(Date.now() + 3600 * 1000).toISOString()); assert.equal(ok.status, 200, ok.text);
  });
});

describe('approving one post: the time', () => {
  const approve = (w, i, body) => api.call('POST', `/organizations/${w.ws.org}/content-batch-items/${w.items[i]}/approve`, { token: w.ws.owner.token, body: { accountsByPlatform: { instagram: w.acct }, ...body } });
  test('no time chosen: the planned day and time, in the business time zone, is used', async () => {
    const w = await world([{ date: `${Y}-12-20`, bestTime: '9:00 AM' }]); await setZone(w, 'Asia/Kolkata');
    const r = await approve(w, 0, {}); assert.equal(r.status, 200, r.text);
    assert.equal(r.json.data.scheduledAt, `${Y}-12-20T03:30:00.000Z`); assert.equal(r.json.data.timezone, 'Asia/Kolkata');
    const p = await postFor(w, 0); assert.equal(p.status, 'scheduled'); assert.equal(p.approvalStatus, 'approved'); assert.equal(new Date(p.scheduledAt).toISOString(), `${Y}-12-20T03:30:00.000Z`);
  });
  test('only a date sent (what the screen used to send): the same, never midnight UTC', async () => {
    const w = await world([{ date: `${Y}-12-20`, bestTime: '7pm' }]); await setZone(w, 'Asia/Kolkata');
    const r = await approve(w, 0, { scheduledAt: `${Y}-12-20` }); assert.equal(r.status, 200, r.text);
    assert.equal(r.json.data.scheduledAt, `${Y}-12-20T13:30:00.000Z`);
  });
  test('no time chosen and no time zone known: asked, nothing scheduled; a chosen time needs no zone', async () => {
    const w = await world([{ date: `${Y}-12-20`, bestTime: '9am' }], { country: 'United States' });
    const r = await approve(w, 0, {}); assert.equal(r.status, 422); assert.equal(r.json.error.code, 'TIMEZONE_REQUIRED'); assert.equal(await SocialPost.count({ where: { organizationId: w.ws.org } }), 0);
    const at = new Date(Date.now() + 86400000).toISOString(); const ok = await approve(w, 0, { scheduledAt: at }); assert.equal(ok.status, 200, ok.text); assert.equal(ok.json.data.scheduledAt, at);
  });
  test('a planned day that is already over is refused with the time named', async () => {
    const w = await world([{ date: '2026-01-05', bestTime: '9am' }]); await setZone(w, 'UTC');
    const r = await approve(w, 0, {}); assert.equal(r.status, 422); assert.equal(r.json.error.code, 'SCHEDULE_IN_PAST'); assert.match(r.json.error.message, /2026-01-05 09:00/);
  });
  test('a nonsense time is a 422, not a crash', async () => {
    const w = await world([{ date: `${Y}-12-20`, bestTime: '9am' }]); const r = await approve(w, 0, { scheduledAt: 'tomorrow-ish' }); assert.equal(r.status, 422, r.text);
  });
});

describe('a post approved from a batch really goes out', () => {
  test('approve one post (no time picked) -> it is scheduled and approved -> when its time comes the scheduler publishes it, once, with its caption and picture, and the plan day becomes published', async () => {
    const axios = require('axios'); const postService = require('../../src/services/socialPost.service');
    const w = await world([{ date: `${Y}-12-20`, bestTime: '9:00 AM' }]); await setZone(w, 'Asia/Kolkata');
    const r = await api.call('POST', `/organizations/${w.ws.org}/content-batch-items/${w.items[0]}/approve`, { token: w.ws.owner.token, body: { accountsByPlatform: { instagram: w.acct } } });
    assert.equal(r.status, 200, r.text);
    const post = await postFor(w, 0); assert.equal(post.status, 'scheduled'); assert.equal(post.approvalStatus, 'approved');
    assert.ok(!(await postService.findDuePosts()).some((x) => x.id === post.id), 'not due before its time');
    await SocialPost.update({ scheduledAt: new Date(Date.now() - 60000) }, { where: { id: post.id } }); // its time has come
    const real = { post: axios.post, get: axios.get, log: console.log }; const sent = [];
    axios.post = async (url, body, cfg = {}) => { sent.push({ url: String(url), params: cfg.params || body }); return { data: { id: /media_publish/.test(url) ? 'IGPOST_B' : 'CONT_B' } }; };
    axios.get = async () => ({ data: { status_code: 'FINISHED' } }); console.log = () => {};
    try {
      for (const due of (await postService.findDuePosts()).filter((x) => x.id === post.id)) await postService.autoPublishDuePost(due);
    } finally { axios.post = real.post; axios.get = real.get; console.log = real.log; }
    const done = await SocialPost.findByPk(post.id); assert.equal(done.status, 'published'); assert.equal(done.platformPostId, 'IGPOST_B');
    const create = sent.find((x) => /\/media$/.test(x.url)); assert.ok(create, 'a media container was made'); assert.equal(create.params.image_url, 'https://img.example.test/c.png'); assert.match(create.params.caption, /Caption for the day/);
    assert.equal(sent.filter((x) => /media_publish/.test(x.url)).length, 1, 'published once');
    assert.equal((await h.models.CalendarEntry.findByPk(post.calendarEntryId)).status, 'published', 'the plan day is marked published');
  });
});

describe('approving never marks a post scheduled when nothing was scheduled', () => {
  const approve = (w, body) => api.call('POST', `/organizations/${w.ws.org}/content-batch-items/${w.items[0]}/approve`, { token: w.ws.owner.token, body });
  test('no account chosen: refused with a clear message, the post stays ready, no post exists', async () => {
    const w = await world([{ date: `${Y}-12-20`, bestTime: '9am' }]); await setZone(w, 'UTC');
    for (const body of [{}, { accountsByPlatform: {} }, { accountsByPlatform: { instagram: '' } }]) {
      const r = await approve(w, body); assert.equal(r.status, 422, r.text); assert.equal(r.json.error.code, 'ACCOUNT_REQUIRED'); assert.match(r.json.error.message, /instagram/i);
    }
    assert.equal((await ContentBatchItem.findByPk(w.items[0])).status, 'ready'); assert.equal(await SocialPost.count({ where: { organizationId: w.ws.org } }), 0);
    const ok = await approve(w, { accountsByPlatform: { instagram: w.acct } }); assert.equal(ok.status, 200, ok.text); assert.equal((await ContentBatchItem.findByPk(w.items[0])).status, 'scheduled');
  });
  test('the whole-batch action with no account: every day is left out with the reason, nothing is marked scheduled', async () => {
    const w = await world([{ date: `${Y}-12-20`, bestTime: '9am' }, { date: `${Y}-12-21`, bestTime: '9am' }]); await setZone(w, 'UTC');
    const r = await api.call('POST', `/organizations/${w.ws.org}/content-batches/${w.batchId}/auto-schedule`, { token: w.ws.owner.token, body: { accountsByPlatform: {} } });
    assert.equal(r.status, 200, r.text); assert.equal(r.json.data.scheduled.length, 0); assert.equal(r.json.data.skipped.length, 2); assert.match(r.json.data.skipped[0].reason, /account/i);
    assert.equal(await ContentBatchItem.count({ where: { batchId: w.batchId, status: 'scheduled' } }), 0);
  });
  test('Drafts lists the made posts that wait for a person, and drops them once scheduled', async () => {
    const w = await world([{ date: `${Y}-12-20`, bestTime: '9am' }, { date: `${Y}-12-21`, bestTime: '9am' }]); await setZone(w, 'UTC');
    const list = () => api.call('GET', `/organizations/${w.ws.org}/content-batch-items/ready`, { token: w.ws.owner.token });
    let r = await list(); assert.equal(r.status, 200, r.text); assert.equal(r.json.data.items.length, 2); assert.ok(r.json.data.items[0].batch.id === w.batchId && r.json.data.items[0].calendarEntry.topic && r.json.data.items[0].captions.length === 1);
    assert.equal((await approve(w, { accountsByPlatform: { instagram: w.acct } })).status, 200);
    r = await list(); assert.deepEqual(r.json.data.items.map((i) => i.id), [w.items[1]]);
    const other = await h.makeWorkspace(); assert.equal((await api.call('GET', `/organizations/${w.ws.org}/content-batch-items/ready`, { token: other.owner.token })).status, 404);
  });
  test('the migration puts posts that were marked scheduled with no post behind them back to ready, and leaves real ones alone', async () => {
    const w = await world([{ date: `${Y}-12-20`, bestTime: '9am' }, { date: `${Y}-12-21`, bestTime: '9am' }]); await setZone(w, 'UTC');
    assert.equal((await approve(w, { accountsByPlatform: { instagram: w.acct } })).status, 200);       // item 0: a real scheduled post
    await ContentBatchItem.update({ status: 'scheduled' }, { where: { id: w.items[1] } });            // item 1: "scheduled" with nothing behind it (the old bug)
    await require('../../src/db/migrations/20260101000175-batch-paused-and-unscheduled-items').up(h.sequelize.getQueryInterface());
    assert.equal((await ContentBatchItem.findByPk(w.items[0])).status, 'scheduled'); assert.equal((await ContentBatchItem.findByPk(w.items[1])).status, 'ready');
  });
});

describe('a caption that failed its quality check says why, and can be fixed in place', () => {
  const failedWorld = async (text) => {
    const w = await world([{ date: `${Y}-12-20`, bestTime: '9:00 AM', captionStatus: 'failed' }]); await setZone(w, 'Asia/Kolkata');
    await h.models.Caption.update({ text }, { where: { content_batch_item_id: w.items[0] } });
    return w;
  };
  const batchJson = async (w) => (await api.call('GET', `/organizations/${w.ws.org}/content-batches/${w.batchId}`, { token: w.ws.owner.token })).json.data.batch;
  const captionOf = async (w) => h.models.Caption.findOne({ where: { contentBatchItemId: w.items[0] } });

  test('the batch lists the exact promise that is not backed, and scheduling says it in the message', async () => {
    const w = await failedWorld('Grab it today: 50% off and a lifetime guarantee on every bag.');
    const c = (await batchJson(w)).items[0].captions[0];
    assert.equal(c.qualityStatus, 'failed'); assert.ok(c.qualityReasons.length >= 1, 'reasons are given');
    assert.ok(c.qualityReasons.some((r) => /50% off|lifetime guarantee/i.test(r)), c.qualityReasons.join(' | '));
    const r = await schedule(w); assert.equal(r.status, 200, r.text);
    const skipped = r.json.data.skipped[0]; assert.match(skipped.reason, /instagram caption cannot be scheduled yet/); assert.match(skipped.reason, /50% off|lifetime guarantee/i); assert.match(skipped.reason, /Edit the caption/);
    const one = await api.call('POST', `/organizations/${w.ws.org}/content-batch-items/${w.items[0]}/approve`, { token: w.ws.owner.token, body: { accountsByPlatform: { instagram: w.acct } } });
    assert.equal(one.status, 422); assert.equal(one.json.error.code, 'QUALITY_BLOCKED'); assert.match(one.json.error.message, /50% off|lifetime guarantee/i);
    assert.equal(await SocialPost.count({ where: { organizationId: w.ws.org } }), 0, 'nothing was scheduled');
  });

  test('editing the caption removes the block: the same post then schedules', async () => {
    const w = await failedWorld('Grab it today: 50% off and a lifetime guarantee on every bag.'); const cap = await captionOf(w);
    const edit = await api.call('PATCH', `/organizations/${w.ws.org}/captions/${cap.id}`, { token: w.ws.owner.token, body: { text: 'A bag built for the daily commute.' } });
    assert.equal(edit.status, 200, edit.text);
    const after = (await batchJson(w)).items[0].captions[0]; assert.equal(after.text, 'A bag built for the daily commute.'); assert.notEqual(after.qualityStatus, 'failed'); assert.equal(after.qualityReasons, undefined);
    const r = await api.call('POST', `/organizations/${w.ws.org}/content-batch-items/${w.items[0]}/approve`, { token: w.ws.owner.token, body: { accountsByPlatform: { instagram: w.acct } } });
    assert.equal(r.status, 200, r.text); const p = await SocialPost.findOne({ where: { organizationId: w.ws.org } }); assert.match(p.caption, /daily commute/); assert.equal(p.status, 'scheduled');
  });

  test('a caption the reviewer rejected shows the reviewer\'s reasons; viewers cannot edit', async () => {
    const w = await failedWorld('Plain words with nothing to flag.');
    await h.models.Caption.update({ generationProvenance: { quality: { verdict: 'reject', reasons: ['Brand fit 4/10: sounds generic'] } } }, { where: { content_batch_item_id: w.items[0] } });
    const c = (await batchJson(w)).items[0].captions[0];
    assert.equal(c.qualityStatus, 'failed'); assert.deepEqual(c.qualityReasons, ['The quality reviewer rejected this post: Brand fit 4/10: sounds generic']);
    const viewer = await w.ws.withRole('viewer'); const cap = await captionOf(w);
    assert.equal((await api.call('PATCH', `/organizations/${w.ws.org}/captions/${cap.id}`, { token: viewer.token, body: { text: 'x' } })).status, 403);
  });

  test('pressing Edit then Save without changing anything does not lift the block (a stray space or line break is not a change)', async () => {
    const w = await failedWorld('Grab it today: 50% off and a lifetime guarantee on every bag.'); const cap = await captionOf(w);
    const same = await api.call('PATCH', `/organizations/${w.ws.org}/captions/${cap.id}`, { token: w.ws.owner.token, body: { text: 'Grab it today: 50% off and a lifetime guarantee on every bag.\n' } });
    assert.equal(same.status, 200, same.text);
    assert.equal((await captionOf(w)).qualityStatus, 'failed');
    // same for a post the reviewer rejected, which has no promise of its own to find: the old code cleared this on any save
    const w2 = await failedWorld('Plain words with nothing to flag.\n');
    await h.models.Caption.update({ generationProvenance: { quality: { verdict: 'reject', reasons: ['Clarity 3/10'] } } }, { where: { content_batch_item_id: w2.items[0] } });
    const cap2 = await captionOf(w2);
    assert.equal((await api.call('PATCH', `/organizations/${w2.ws.org}/captions/${cap2.id}`, { token: w2.ws.owner.token, body: { text: 'Plain words with nothing to flag.' } })).status, 200);
    assert.equal((await captionOf(w2)).qualityStatus, 'failed', 'unchanged words keep the verdict');
    const r = await api.call('POST', `/organizations/${w2.ws.org}/content-batch-items/${w2.items[0]}/approve`, { token: w2.ws.owner.token, body: { accountsByPlatform: { instagram: w2.acct } } });
    assert.equal(r.status, 422); assert.equal(r.json.error.code, 'QUALITY_BLOCKED'); assert.match(r.json.error.message, /Clarity 3\/10/);
    // a real change does lift it
    await api.call('PATCH', `/organizations/${w2.ws.org}/captions/${cap2.id}`, { token: w2.ws.owner.token, body: { text: 'Rewritten with a real point of view.' } });
    assert.equal((await captionOf(w2)).qualityStatus, 'needs_review');
  });

  test('a caption marked failed only because of what sat next to it (older batches) is not blocked, is shown as needing a read, and schedules', async () => {
    const w = await failedWorld('A bag built for the daily commute.');
    await h.models.Caption.update({ generationProvenance: { quality: { verdict: 'revise', reasons: ['"50% off" is a discount that is not in the product facts, brand profile or what you wrote for this piece.'] } } }, { where: { content_batch_item_id: w.items[0] } });
    const c = (await batchJson(w)).items[0].captions[0];
    assert.equal(c.qualityStatus, 'needs_review'); assert.equal(c.qualityReasons, undefined);
    const r = await api.call('POST', `/organizations/${w.ws.org}/content-batch-items/${w.items[0]}/approve`, { token: w.ws.owner.token, body: { accountsByPlatform: { instagram: w.acct } } });
    assert.equal(r.status, 200, r.text);
    const p = await SocialPost.findOne({ where: { organizationId: w.ws.org } }); assert.equal(p.approvalStatus, 'approved'); assert.equal(p.qualityStatus, 'needs_review');
  });
});
