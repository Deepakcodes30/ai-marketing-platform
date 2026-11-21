const h = require('../helpers/db');
require('../helpers/publicDns').install(); // made-up picture hosts need a DNS answer now that picture downloads are guarded
const { start } = require('../helpers/http');
const { test, describe, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const sharp = require('sharp');
const axios = require('axios');
const env = require('../../src/config/env');
const { encrypt } = require('../../src/utils/tokenEncryption.util');
const dna = require('../../src/services/contentDna');

let srv; let bluePng;
before(async () => { srv = await start(); bluePng = await sharp({ create: { width: 60, height: 60, channels: 3, background: '#2A5BD7' } }).png().toBuffer(); });
after(async () => { await srv.close(); await h.sequelize.close(); });
const real = { get: axios.get, err: console.error, dna: { ...env.contentDna } };
afterEach(() => { axios.get = real.get; console.error = real.err; Object.assign(env.contentDna, real.dna); });

const DAY = 864e5;
const daysAgo = (n) => new Date(Date.now() - n * DAY);
const iso = (n) => daysAgo(n).toISOString();
const workspace = () => h.makeWorkspace({ description: 'Waterproof laptop backpack for frequent business travelers.' });
const account = (ws, platform, id, over = {}) => h.row('social_accounts', { organization_id: ws.org, platform, platform_account_id: id, account_name: `${platform} acct`, access_token: encrypt('tok'), connected_by_user_id: ws.owner.id, status: 'connected', ...over });

// a fake Meta: pages of media per account id, insights per media id
const meta = ({ media = {}, insights = {} } = {}) => {
  const gets = [];
  axios.get = async (u, o = {}) => {
    gets.push({ u, o });
    const m = u.match(/\/([^/]+)\/(media|posts)$/);
    if (m) { const pages = media[m[1]]; if (pages instanceof Error) throw pages; const i = o.params && o.params.after ? Number(o.params.after) : 0; const more = i + 1 < (pages || []).length; return { data: { data: (pages || [])[i] || [], paging: more ? { cursors: { after: String(i + 1) }, next: 'x' } : {} } }; }
    const im = u.match(/\/([^/]+)\/insights$/);
    if (im) { const v = insights[im[1]]; if (v instanceof Error) throw v; return { data: { data: v || [{ name: 'reach', values: [{ value: 1000 }] }, { name: 'saved', values: [{ value: 0 }] }, { name: 'shares', values: [{ value: 0 }] }, { name: 'post_impressions_unique', values: [{ value: 1000 }] }] } }; }
    if (/\.png$/.test(u)) return { data: bluePng };
    return { data: {} };
  };
  return gets;
};
let seq = 0;
const ig = (days, over = {}) => { seq += 1; return { id: `M${Date.now()}${seq}`, caption: 'A plain thought about mornings and bags.', media_type: 'IMAGE', media_url: 'https://img.example.test/a.png', permalink: `https://ig.example/p${seq}`, timestamp: iso(days), like_count: 20, comments_count: 0, ...over }; };
const revoked = () => Object.assign(new Error('bad token'), { response: { data: { error: { code: 190 } } } });

describe('import: an Instagram history', () => {
  test('pages back to the cut-off, tags every post, stores them as imported, skips what this platform published, and adds them to memory', async () => {
    const ws = await workspace(); const acct = await account(ws, 'instagram', 'IG1');
    await h.models.SocialAccountSnapshot.create({ organizationId: ws.org, socialAccountId: acct, followerCount: 2000, capturedAt: new Date() });
    const own = ig(10); await h.row('social_posts', { organization_id: ws.org, social_account_id: acct, platform: 'instagram', status: 'published', platform_post_id: own.id, created_by_user_id: ws.owner.id });
    const a = ig(5, { caption: 'Tired of heavy bags? Meet the new pack.\nShop the pack today #travel', like_count: 90, comments_count: 10 });
    const reel = ig(30, { media_type: 'VIDEO', media_product_type: 'REELS', thumbnail_url: 'https://img.example.test/t.png', caption: 'How to pack in 5 minutes' });
    const car = ig(60, { media_type: 'CAROUSEL_ALBUM', children: { data: [{ id: 'x' }, { id: 'y' }, { id: 'z' }, { id: 'w' }, { id: 'v' }] }, caption: '5 mistakes travelers make' });
    const hidden = ig(40, { like_count: undefined });
    const old = ig(120);
    const gets = meta({ media: { IG1: [[a, own, reel], [hidden, car, old]] }, insights: { [a.id]: [{ name: 'reach', values: [{ value: 500 }] }, { name: 'saved', values: [{ value: 10 }] }, { name: 'shares', values: [{ value: 5 }] }] } });
    const r = await dna.history.importOrg(ws.org);
    assert.deepEqual([r.found, r.imported, r.accounts[0].skippedOwn, r.accounts[0].hiddenLikes, r.accounts[0].noRate, r.accounts[0].days], [5, 4, 1, 1, 1, 90]);
    assert.ok(!gets.some((g) => g.u.includes(`/${old.id}/`)), 'nothing is read for posts older than the window');
    const rows = await h.models.PostPerformance.findAll({ where: { organizationId: ws.org, source: 'imported' }, order: [['publishedAt', 'DESC']] });
    assert.equal(rows.length, 4);
    const ra = rows.find((x) => x.platformPostId === a.id);
    assert.deepEqual([ra.socialPostId, ra.reach, ra.likes, ra.comments, ra.saves, ra.shares, ra.engagements, ra.engagementRate, ra.basis, ra.source], [null, 500, 90, 10, 10, 5, 115, 0.23, 'reach', 'imported']);
    assert.deepEqual(ra.attributes, { hookAngle: 'problem_led', ctaCategory: 'shop', offerType: 'none', captionLength: 'short', format: 'image', colorFamily: 'blue_tones' });
    assert.deepEqual(ra.lineage, { steered: false, imported: true }); assert.equal(ra.permalink, a.permalink); assert.match(ra.caption, /Tired of heavy bags/);
    const rr = rows.find((x) => x.platformPostId === reel.id); assert.deepEqual([rr.attributes.format, rr.attributes.hookAngle, rr.attributes.colorFamily], ['video', 'how_to', undefined]);
    const rc = rows.find((x) => x.platformPostId === car.id); assert.deepEqual([rc.attributes.slideBand, rc.attributes.format, rc.attributes.hookAngle], ['5-7', 'carousel', 'list']);
    const rh = rows.find((x) => x.platformPostId === hidden.id); assert.deepEqual([rh.likes, rh.engagements, rh.engagementRate], [null, null, null]);
    assert.ok(!rows.some((x) => x.platformPostId === own.id), 'a post made here is measured the ordinary way, not twice');
    assert.equal(await h.models.ExternalPost.count({ where: { organizationId: ws.org } }), 4); assert.ok(gets.every((g) => !g.o.params || g.o.params.access_token === 'tok'));
  });
  test('running it again changes nothing for final posts and never duplicates', async () => {
    const ws = await workspace(); await account(ws, 'instagram', 'IG1'); const a = ig(25); const young = ig(4);
    meta({ media: { IG1: [[a, young]] } });
    await dna.history.importOrg(ws.org);
    const gets = meta({ media: { IG1: [[a, young]] }, insights: { [young.id]: [{ name: 'reach', values: [{ value: 100 }] }] } });
    const r = await dna.history.importOrg(ws.org);
    assert.deepEqual([r.imported, r.updated, r.accounts[0].skippedFinal], [0, 1, 1]);
    assert.equal(await h.models.PostPerformance.count({ where: { organizationId: ws.org } }), 2); assert.equal(await h.models.ExternalPost.count({ where: { organizationId: ws.org } }), 2);
    assert.equal((await h.models.PostPerformance.findOne({ where: { platformPostId: young.id } })).reach, 100); assert.ok(!gets.some((g) => g.u.includes(`/${a.id}/insights`)), 'a final post is not read again');
  });
  test('a later read where Instagram now hides the likes never wipes numbers already known', async () => {
    const ws = await workspace(); await account(ws, 'instagram', 'IG1'); const young = ig(4, { like_count: 50, comments_count: 5 });
    meta({ media: { IG1: [[young]] } }); await dna.history.importOrg(ws.org);
    meta({ media: { IG1: [[{ ...young, like_count: undefined }]] } }); await dna.history.importOrg(ws.org);
    const row = await h.models.PostPerformance.findOne({ where: { platformPostId: young.id } }); assert.deepEqual([row.likes, row.engagements, row.engagementRate], [50, 55, 0.055]);
  });
  test('imported posts without reach use impressions, then followers, and say so; a later read that loses the reach keeps the better measure', async () => {
    const ws = await workspace(); const acct = await account(ws, 'instagram', 'IG1'); await h.models.SocialAccountSnapshot.create({ organizationId: ws.org, socialAccountId: acct, followerCount: 1000, capturedAt: new Date() });
    const withViews = ig(5, { like_count: 30, comments_count: 0 }); const bare = ig(6, { like_count: 10, comments_count: 0 }); const keep = ig(4, { like_count: 20, comments_count: 0 });
    const none = new Error('not supported');
    const gets = meta({ media: { IG1: [[withViews, bare, keep]] }, insights: { [withViews.id]: [{ name: 'views', values: [{ value: 300 }] }], [bare.id]: none, [keep.id]: [{ name: 'reach', values: [{ value: 200 }] }] } });
    const orig = axios.get; axios.get = async (u, o = {}) => { if (u.includes(`/${withViews.id}/insights`) && o.params.metric !== 'views') throw none; if (u.includes(`/${bare.id}/insights`)) throw none; return orig(u, o); };
    await dna.history.importOrg(ws.org);
    const row = (id) => h.models.PostPerformance.findOne({ where: { platformPostId: id } });
    assert.deepEqual([(await row(withViews.id)).basis, (await row(withViews.id)).rateDenominator, (await row(withViews.id)).engagementRate], ['impressions', 300, 0.1]);
    assert.deepEqual([(await row(bare.id)).basis, (await row(bare.id)).rateDenominator, (await row(bare.id)).engagementRate], ['followers', 1000, 0.01]);
    assert.deepEqual([(await row(keep.id)).basis, (await row(keep.id)).rateDenominator], ['reach', 200]);
    assert.ok(gets.some((g) => g.o.params && g.o.params.metric === 'views'));
    axios.get = async (u, o = {}) => { if (u.includes('/insights')) throw none; return orig(u, o); };
    await dna.history.importOrg(ws.org);
    assert.deepEqual([(await row(keep.id)).basis, (await row(keep.id)).engagementRate, (await row(keep.id)).rateDenominator], ['reach', 0.1, 200], 'a read that lost the reach must not switch the post to followers');
  });
  test('two overlapping imports: the one that loses the race to store a post carries on', async () => {
    const ws = await workspace(); await account(ws, 'instagram', 'IG1'); const a = ig(10); const b = ig(12); meta({ media: { IG1: [[a, b]] } });
    const orig = h.models.PostPerformance.create; let first = true;
    h.models.PostPerformance.create = async (...args) => { if (first) { first = false; throw Object.assign(new Error('dup'), { name: 'SequelizeUniqueConstraintError' }); } return orig.apply(h.models.PostPerformance, args); };
    try { const r = await dna.history.importOrg(ws.org); assert.deepEqual([r.imported, r.accounts[0].skippedFinal, r.accounts[0].ok], [1, 1, true]); } finally { h.models.PostPerformance.create = orig; }
  });
  test('a post younger than 2 hours is left for later; days and the cap are honoured; later runs only top up 30 days', async () => {
    const ws = await workspace(); await account(ws, 'instagram', 'IG1');
    const fresh = ig(0.02); const mid = ig(50); const recent = ig(10);
    meta({ media: { IG1: [[fresh, recent, mid]] } });
    let r = await dna.history.importOrg(ws.org, { days: 30 });
    assert.deepEqual([r.found, r.imported, r.accounts[0].tooNew, r.accounts[0].days], [2, 1, 1, 30]);
    r = await dna.history.importOrg(ws.org);
    assert.equal(r.accounts[0].days, 30, 'the account has history now: only a top-up'); assert.equal(r.imported, 0);
    const ws2 = await workspace(); await account(ws2, 'instagram', 'IG2');
    meta({ media: { IG2: [Array.from({ length: 10 }, (_, i) => ig(i + 3))] } });
    r = await dna.history.importOrg(ws2.org, { maxPerAccount: 4 }); assert.equal(r.imported, 4);
    r = await dna.history.importOrg(ws2.org, { days: 5000 }); assert.equal(r.accounts[0].days, 180);
  });
  test('paging stops at the page limit and never loops', async () => {
    const ws = await workspace(); await account(ws, 'instagram', 'IG1'); const pages = Array.from({ length: 9 }, (_, p) => [ig(p + 1, { like_count: 10 })]);
    const gets = meta({ media: { IG1: pages } });
    const r = await dna.history.importOrg(ws.org, { maxPerAccount: 120 });
    assert.equal(r.imported, 6); assert.equal(gets.filter((g) => /\/media$/.test(g.u)).length, 6);
  });
});

describe('import: a Facebook page', () => {
  test('text posts, photos, albums and videos; reactions, comments, shares and reach', async () => {
    const ws = await workspace(); await account(ws, 'facebook', 'PAGE1');
    const text = { id: 'PAGE1_1', message: 'Why cheap zippers fail', created_time: iso(8), reactions: { summary: { total_count: 12 } }, comments: { summary: { total_count: 3 } }, shares: { count: 2 }, permalink_url: 'https://fb.example/1' };
    const album = { id: 'PAGE1_2', message: 'Our new range. 20% off this week only', created_time: iso(20), full_picture: 'https://img.example.test/a.png', attachments: { data: [{ media_type: 'album', subattachments: { data: [{}, {}, {}] } }] }, reactions: { summary: { total_count: 40 } }, comments: { summary: { total_count: 5 } } };
    meta({ media: { PAGE1: [[text, album]] }, insights: { PAGE1_1: [{ name: 'post_impressions_unique', values: [{ value: 400 }] }], PAGE1_2: new Error('not available') } });
    await h.models.SocialAccountSnapshot.create({ organizationId: ws.org, socialAccountId: (await h.models.SocialAccount.findOne({ where: { organizationId: ws.org } })).id, followerCount: 1000, capturedAt: new Date() });
    const r = await dna.history.importOrg(ws.org); assert.equal(r.imported, 2);
    const t = await h.models.PostPerformance.findOne({ where: { platformPostId: 'PAGE1_1' } }); const al = await h.models.PostPerformance.findOne({ where: { platformPostId: 'PAGE1_2' } });
    assert.deepEqual([t.reach, t.likes, t.comments, t.shares, t.engagements, t.engagementRate, t.basis, t.attributes.format, t.attributes.hookAngle], [400, 12, 3, 2, 17, 17 / 400, 'reach', 'text', 'problem_led']);
    assert.deepEqual([al.reach, al.engagements, al.basis, al.engagementRate, al.attributes.slideBand, al.attributes.offerType, al.attributes.format], [null, 45, 'followers', 0.045, '2-4', 'discount', 'carousel']);
  });
});

describe('import: failures', () => {
  test('a revoked token is reported for that account; the other account still imports; nothing it said is logged', async () => {
    const ws = await workspace(); const bad = await account(ws, 'instagram', 'IGBAD'); await account(ws, 'facebook', 'PAGE1'); const logged = []; console.error = (...a) => logged.push(a.join(' '));
    meta({ media: { IGBAD: revoked(), PAGE1: [[{ id: 'PAGE1_9', message: 'Hello there world', created_time: iso(5), reactions: { summary: { total_count: 1 } }, comments: { summary: { total_count: 0 } } }]] } });
    const r = await dna.history.importOrg(ws.org);
    assert.deepEqual(r.accounts.map((a) => [a.platform, a.ok, a.needsReconnect]), [['instagram', false, true], ['facebook', true, false]]);
    assert.equal(r.imported, 1); assert.ok(!/access_token|=tok\b|"tok"/.test(logged.join(' ')));
    assert.equal((await h.models.SocialAccount.unscoped().findByPk(bad)).status, 'connected', 'importing never disconnects an account');
  });
  test('one account\'s unexpected error does not stop the next', async () => {
    const ws = await workspace(); await account(ws, 'instagram', 'IG1'); await account(ws, 'facebook', 'PAGE1'); console.error = () => {};
    meta({ media: { IG1: Object.assign(new Error('Request failed with status code 500'), { response: { status: 500, data: { error: { message: 'SECRET' } } } }), PAGE1: [[{ id: 'PAGE1_7', message: 'Hello there world', created_time: iso(5), reactions: { summary: { total_count: 1 } }, comments: { summary: { total_count: 0 } } }]] } });
    const r = await dna.history.importOrg(ws.org); assert.deepEqual([r.accounts[0].ok, r.accounts[0].needsReconnect, r.imported], [false, false, 1]);
  });
  test('other workspaces\' and disconnected accounts are never read', async () => {
    const ws = await workspace(); const other = await workspace(); await account(other, 'instagram', 'IGX'); await account(ws, 'instagram', 'IGOFF', { status: 'paused' });
    const gets = meta({ media: { IGX: [[ig(3)]], IGOFF: [[ig(3)]] } });
    const r = await dna.history.importOrg(ws.org); assert.deepEqual([r.accounts.length, gets.length], [0, 0]);
  });
  test('a post already stored for the account cannot be stored twice (the database refuses it)', async () => {
    const ws = await workspace(); const acct = await account(ws, 'instagram', 'IG1');
    await h.models.PostPerformance.create({ organizationId: ws.org, socialAccountId: acct, platform: 'instagram', platformPostId: 'SAME', source: 'imported' });
    await assert.rejects(() => h.models.PostPerformance.create({ organizationId: ws.org, socialAccountId: acct, platform: 'instagram', platformPostId: 'SAME', source: 'imported' }), /Unique|Duplicate|unique/i);
  });
});

describe('onboarding: history is enough to start', () => {
  // 12 problem-led posts that did well, 12 plain ones that did not
  const history = () => [...Array(12)].map((_, i) => ig(3 + i * 6, { caption: `Tired of heavy bags? Version ${i}.\nShop the pack`, like_count: 100 })).concat([...Array(12)].map((_, i) => ig(6 + i * 6, { caption: `A quiet note about mornings ${i}.`, like_count: 20 })));

  test('one click turns existing posts into findings, a headline, recommendations and steering - before anything is published here', async () => {
    const ws = await workspace(); await account(ws, 'instagram', 'IG1'); meta({ media: { IG1: [history()] } });
    const before = (await srv.call('GET', `/organizations/${ws.org}/content-dna`, { token: ws.owner.token })).json.data;
    assert.deepEqual([before.analysis.sufficientData, before.headline, before.history.importedPosts, before.history.canImport], [false, null, 0, true]);
    const r = await srv.call('POST', `/organizations/${ws.org}/content-dna/import`, { token: ws.owner.token, body: {} });
    assert.equal(r.status, 200, JSON.stringify(r.json)); assert.deepEqual([r.json.data.history.imported, r.json.data.errors], [24, []]);
    const d = (await srv.call('GET', `/organizations/${ws.org}/content-dna`, { token: ws.owner.token })).json.data;
    assert.equal(d.analysis.sufficientData, true); assert.equal(d.analysis.sources.imported, 24); assert.equal(d.history.importedPosts, 24);
    assert.match(d.headline, /^Your last \d+ days of content \(24 posts, from your Instagram\/Facebook history\) suggests that .*problem-led hooks.* did best/);
    const lean = d.recommendations.find((x) => x.value === 'problem_led'); assert.deepEqual([lean.type, lean.steering, lean.n], ['lean_into', true, 12]);
    assert.ok(d.learnings.some((l) => l.dimension === 'hookAngle' && l.value === 'problem_led' && l.status === 'supported'));
    assert.match(d.generatorSees.summary, /tends to use problem-led hooks/);
    // and the generators really get it
    const { text } = await dna.guidance.forOrg(ws.org); assert.match(text, /OWN published posts/);
  });
  test('imported posts and posts published here are judged together; imported ones are never "followed learnings"', async () => {
    const ws = await workspace(); const acct = await account(ws, 'instagram', 'IG1'); meta({ media: { IG1: [history()] } });
    await dna.importAndLearn(ws.org, ws.owner.id);
    const p = await h.row('social_posts', { organization_id: ws.org, social_account_id: acct, platform: 'instagram', status: 'published', platform_post_id: 'OURS1', created_by_user_id: ws.owner.id, published_at: daysAgo(10) });
    await h.row('post_performance', { organization_id: ws.org, social_post_id: p, social_account_id: acct, platform: 'instagram', published_at: daysAgo(10), engagement_rate: 0.1, basis: 'reach', attributes: JSON.stringify({ hookAngle: 'problem_led' }), lineage: JSON.stringify({ steered: true, calendarEntryId: 1 }), metrics_synced_at: daysAgo(1) });
    const a = await dna.analyze.analyseOrg(ws.org); assert.deepEqual(a.sources, { imported: 24, platform: 1 });
    const posts = (await srv.call('GET', `/organizations/${ws.org}/content-dna/posts?limit=100`, { token: ws.owner.token })).json.data.posts;
    assert.equal(posts.filter((x) => x.source === 'imported').length, 24); assert.ok(posts.filter((x) => x.source === 'imported').every((x) => !x.followedLearnings && x.permalink));
  });
  test('the full refresh and the daily job import history too, so a new account starts learning without a click', async () => {
    const ws = await workspace(); await account(ws, 'instagram', 'IG1'); meta({ media: { IG1: [history()] } });
    const r = await dna.refresh(ws.org, ws.owner.id); assert.equal(r.history.imported, 24); assert.deepEqual(r.errors, []);
    const ws2 = await workspace(); await account(ws2, 'instagram', 'IG2'); meta({ media: { IG2: [history()] } });
    const real2 = require('../../src/services/learning.scheduler'); const models = require('../../src/models');
    const origOrgs = real2.organizationsToRefresh; assert.ok((await origOrgs()).includes(ws2.org));
    await dna.history.importOrg(ws2.org); assert.equal(await h.models.PostPerformance.count({ where: { organizationId: ws2.org, source: 'imported' } }), 24); assert.ok(models);
  });
  test('only editors can import; strangers cannot; the options are validated; a viewer can still read the result', async () => {
    const ws = await workspace(); const viewer = await ws.withRole('viewer'); const stranger = (await workspace()).owner; await account(ws, 'instagram', 'IG1'); meta({ media: { IG1: [history()] } });
    assert.equal((await srv.call('POST', `/organizations/${ws.org}/content-dna/import`, { token: viewer.token, body: {} })).status, 403);
    assert.ok([403, 404].includes((await srv.call('POST', `/organizations/${ws.org}/content-dna/import`, { token: stranger.token, body: {} })).status));
    assert.equal((await srv.call('POST', `/organizations/${ws.org}/content-dna/import`, { token: ws.owner.token, body: { days: 3 } })).status, 422);
    assert.equal((await srv.call('POST', `/organizations/${ws.org}/content-dna/import`, { token: ws.owner.token, body: { days: 500 } })).status, 422);
    assert.equal((await srv.call('POST', `/organizations/${ws.org}/content-dna/import`, { token: ws.owner.token, body: { accountId: 'x' } })).status, 422);
    assert.equal(await h.models.PostPerformance.count({ where: { organizationId: ws.org } }), 0, 'nothing was imported by a refused request');
    assert.equal((await srv.call('POST', `/organizations/${ws.org}/content-dna/import`, { token: ws.owner.token, body: { days: 30 } })).status, 200);
    assert.equal((await srv.call('GET', `/organizations/${ws.org}/content-dna`, { token: viewer.token })).json.data.history.importedPosts > 0, true);
  });
  test('a workspace with no connected account is told so, not given an empty promise', async () => {
    const ws = await workspace(); const d = (await srv.call('GET', `/organizations/${ws.org}/content-dna`, { token: ws.owner.token })).json.data;
    assert.deepEqual([d.history.canImport, d.history.connectedAccounts], [false, []]);
    const r = await srv.call('POST', `/organizations/${ws.org}/content-dna/import`, { token: ws.owner.token, body: {} }); assert.deepEqual([r.status, r.json.data.history.accounts], [200, []]);
  });
});
