// A planned calendar entry becomes a post: its text from the plan, a picture from the entry or the person's upload, never twice, never for a batch entry.
const h = require('../helpers/db');
const { start } = require('../helpers/http');
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const sharp = require('sharp');

let srv; let png;
before(async () => { srv = await start(); png = await sharp({ create: { width: 64, height: 64, channels: 3, background: '#3366CC' } }).png().toBuffer(); });
after(async () => { await srv.close(); await h.sequelize.close(); });

const setup = async (platform = 'facebook', entryVals = {}) => {
  const ws = await h.makeWorkspace();
  const account = await h.row('social_accounts', { organization_id: ws.org, platform, status: 'connected', platform_account_id: `PG${h.unique()}`, connected_by_user_id: ws.owner.id });
  const entry = await h.models.CalendarEntry.create({ organizationId: ws.org, scheduledDate: '2026-12-20', platform, format: 'image', topic: 'Monsoon sale', hook: 'Rain is coming.', contentConcept: 'Show the waterproof range.', cta: 'Shop now', hashtags: ['#monsoon', '#bags'], bestTime: '18:00', source: 'manual', ...entryVals });
  return { ws, account, entry };
};
const make = (c, body, token = c.ws.owner.token, entryId = c.entry.id) => srv.call('POST', `/organizations/${c.ws.org}/social-posts/from-calendar/${entryId}`, { token, body });
const upload = (c, fields, files = 1) => { const f = new FormData(); Object.entries(fields).forEach(([k, v]) => f.append(k, String(v))); for (let i = 0; i < files; i += 1) f.append('media', new Blob([png], { type: 'image/png' }), `p${i}.png`); return srv.call('POST', `/organizations/${c.ws.org}/social-posts/from-calendar/${c.entry.id}`, { token: c.ws.owner.token, raw: f }); };

describe('a calendar entry becomes a post', () => {
  test('the caption is built from the plan and the post is a draft linked to the entry', async () => {
    const c = await setup(); const r = await make(c, { socialAccountId: c.account });
    assert.equal(r.status, 201, r.text); const p = r.json.data.post;
    assert.equal(p.caption, 'Rain is coming.\n\nShow the waterproof range.\n\nShop now\n\n#monsoon #bags'); assert.equal(p.status, 'draft'); assert.equal(p.calendarEntryId, c.entry.id); assert.equal(p.source, 'from_calendar');
  });
  test('a post can be scheduled at the same time', async () => {
    const c = await setup(); const at = new Date(Date.now() + 86400000).toISOString();
    const r = await make(c, { socialAccountId: c.account, scheduledAt: at }); assert.equal(r.status, 201); assert.equal(r.json.data.post.status, 'scheduled');
  });
  test('Instagram needs a picture: refused without one, and an uploaded picture makes it work', async () => {
    const c = await setup('instagram');
    assert.equal((await make(c, { socialAccountId: c.account })).status, 400);
    const r = await upload(c, { socialAccountId: c.account }); assert.equal(r.status, 201, r.text); assert.equal(r.json.data.post.mediaUrls.length, 1);
  });
  test('a picture already made for the entry is used', async () => {
    const c = await setup('instagram'); const creative = await h.row('creatives', { organization_id: c.ws.org, status: 'completed', image_url: 'https://example.com/made.png' });
    await c.entry.update({ creativeId: creative });
    const r = await make(c, { socialAccountId: c.account }); assert.equal(r.status, 201, r.text); assert.deepEqual(r.json.data.post.mediaUrls, ['https://example.com/made.png']);
  });
  test('an entry that already has a post cannot be turned into a second one', async () => {
    const c = await setup(); assert.equal((await make(c, { socialAccountId: c.account })).status, 201);
    const again = await make(c, { socialAccountId: c.account }); assert.equal(again.status, 409); assert.equal(again.json.error.code, 'ALREADY_HAS_POST'); assert.equal(await h.models.SocialPost.count({ where: { calendarEntryId: c.entry.id } }), 1);
  });
  test('an entry that belongs to a content batch is scheduled from the batch', async () => {
    const c = await setup(); const batch = await h.models.ContentBatch.create({ organizationId: c.ws.org, createdByUserId: c.ws.owner.id, requestedCount: 1, platforms: ['facebook'], startDate: '2026-12-20', status: 'ready' });
    await h.models.ContentBatchItem.create({ batchId: batch.id, organizationId: c.ws.org, calendarEntryId: c.entry.id, status: 'ready' });
    const r = await make(c, { socialAccountId: c.account }); assert.equal(r.status, 409); assert.equal(r.json.error.code, 'BELONGS_TO_BATCH');
  });
  test('the calendar list says which entries already have a post', async () => {
    const c = await setup(); await make(c, { socialAccountId: c.account });
    const list = (await srv.call('GET', `/organizations/${c.ws.org}/calendar-entries`, { token: c.ws.owner.token })).json.data.entries;
    const e = list.find((x) => x.id === c.entry.id); assert.equal(e.posts.length, 1); assert.equal(e.posts[0].status, 'draft'); assert.ok(!('caption' in e.posts[0]));
  });
  test('a viewer cannot; another business cannot; a missing entry or account is a 404', async () => {
    const c = await setup(); const viewer = await c.ws.withRole('viewer'); const other = await h.makeWorkspace();
    assert.equal((await make(c, { socialAccountId: c.account }, viewer.token)).status, 403);
    assert.equal((await make(c, { socialAccountId: c.account }, other.owner.token)).status, 404);
    assert.equal((await make(c, { socialAccountId: c.account }, c.ws.owner.token, 999999)).status, 404);
    assert.equal((await make(c, { socialAccountId: 999999 })).status, 404);
    assert.equal((await make(c, {})).status, 422);
  });
});
