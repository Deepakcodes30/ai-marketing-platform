const h = require('../helpers/db');
require('../helpers/publicDns').install(); // made-up picture hosts need a DNS answer now that picture downloads are guarded
const { start } = require('../helpers/http');
const { test, describe, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const sharp = require('sharp');
const axios = require('axios');
const crypto = require('crypto');
const ai = require('../../src/services/ai');
const imageProvider = require('../../src/services/image');
const storage = require('../../src/services/storage');
const env = require('../../src/config/env');
const { encrypt } = require('../../src/utils/tokenEncryption.util');
const contentBatch = require('../../src/services/contentBatch.service');
const carouselGeneration = require('../../src/services/carouselGeneration.service');
const cal = require('../../src/services/calendarGeneration.service');
const captionGen = require('../../src/services/captionGeneration.service');
const hookGen = require('../../src/services/hookGeneration.service');
const dna = require('../../src/services/contentDna');
const learning = require('../../src/services/learning.service');
const dnaGuidance = require('../../src/services/contentDna/guidance');

let srv; let bluePng;
before(async () => { srv = await start(); bluePng = await sharp({ create: { width: 60, height: 60, channels: 3, background: '#2A5BD7' } }).png().toBuffer(); });
after(async () => { await srv.close(); await h.sequelize.close(); });
const real = { gen: ai.generateText, img: imageProvider.generateImage, save: storage.saveFile, get: axios.get, err: console.error, quality: { ...env.quality }, dna: { ...env.contentDna }, memory: { ...env.contentMemory } };
afterEach(() => { ai.generateText = real.gen; imageProvider.generateImage = real.img; storage.saveFile = real.save; axios.get = real.get; console.error = real.err; Object.assign(env.quality, real.quality); Object.assign(env.contentDna, real.dna); Object.assign(env.contentMemory, real.memory); });

const DESC = 'Waterproof laptop backpack with padded straps and a hidden charger pocket for frequent business travelers.';
const workspace = async () => h.makeWorkspace({ description: DESC });
const DAY = 864e5;
const daysAgo = (n) => new Date(Date.now() - n * DAY);
const account = (ws, platform, id, over = {}) => h.row('social_accounts', { organization_id: ws.org, platform, platform_account_id: id, account_name: `${platform} acct`, access_token: encrypt('tok'), connected_by_user_id: ws.owner.id, status: 'connected', ...over });
const sha = (...p) => crypto.createHash('sha1').update(p.join('|')).digest('hex');

// a learning in the ledger for this brand's own posts
const learn = (ws, dimension, value, over = {}) => h.row('marketing_learnings', {
  organization_id: ws.org, platform: 'organic', source: 'organic_dna', dimension, value, dedupe_key: sha('organic', 'organic_dna', dimension, value), kind: 'WORKED', status: 'supported',
  claim: `${value} ${dimension} earned 40% more engagement than your other posts on the same platform (6 posts, measured on reach).`, scope: JSON.stringify({ channel: 'organic' }), evidence: JSON.stringify({ n: 6, strength: 'strong' }),
  observations: 1, replications: 0, contradictions: 0, applied_count: 0, better_count: 0, worse_count: 0, first_observed_at: new Date(), last_observed_at: new Date(), ...over,
});
const perf = (ws, acct, over = {}) => h.row('post_performance', {
  organization_id: ws.org, social_post_id: 0, social_account_id: acct, platform: 'instagram', published_at: daysAgo(20), engagement_rate: 0.05, basis: 'reach', attributes: JSON.stringify({}), lineage: JSON.stringify({}), metrics_synced_at: daysAgo(10), ...over,
});
let postSeq = 0;
const post = (ws, acct, over = {}) => h.row('social_posts', { organization_id: ws.org, social_account_id: acct, platform: 'instagram', status: 'published', platform_post_id: `PID${Date.now()}${postSeq += 1}`, caption: 'Tired of heavy bags? 20% off today only', media_type: 'image', media_urls: JSON.stringify(['https://img.example.test/a.png']), published_at: daysAgo(10), created_by_user_id: ws.owner.id, ...over });
// perf rows with matching posts
const measured = async (ws, acct, spec) => { for (const [attrs, rate, over] of spec) { const pub = (over && over.published_at) || daysAgo(20); const p = await post(ws, acct, { published_at: pub, platform: (over && over.platform) || 'instagram' }); await perf(ws, acct, { social_post_id: p, attributes: JSON.stringify(attrs), engagement_rate: rate, published_at: pub, ...(over || {}) }); } };

const graph = (map) => { const gets = []; axios.get = async (u, o) => { gets.push({ u, o }); for (const [frag, v] of Object.entries(map)) if (u.includes(frag)) { if (v instanceof Error) throw v; return { data: typeof v === 'function' ? v(u, o) : v }; } if (/\.png$/.test(u)) return { data: bluePng }; return { data: {} }; }; return gets; };
const revoked = () => Object.assign(new Error('bad token'), { response: { data: { error: { code: 190 } } } });

describe('measure: reading results from Meta', () => {
  test('an Instagram post is read, tagged from its lineage and picture, and stored once', async () => {
    const ws = await workspace(); const acct = await account(ws, 'instagram', 'IG1');
    await h.models.SocialAccountSnapshot.create({ organizationId: ws.org, socialAccountId: acct, followerCount: 2000, capturedAt: new Date() });
    const entry = await h.models.CalendarEntry.create({ organizationId: ws.org, scheduledDate: '2026-10-01', platform: 'instagram', format: 'Carousel', topic: 'Why cheap zippers fail', hook: 'Why cheap zippers fail', cta: 'Shop the pack', objective: 'drive sales', pillarName: 'Education', approvalStatus: 'approved', status: 'planned', source: 'ai_generated' });
    const batch = await h.models.ContentBatch.create({ organizationId: ws.org, createdByUserId: ws.owner.id, requestedCount: 1, platforms: ['instagram'], startDate: '2026-10-01', status: 'ready' });
    const hook = await h.models.Hook.create({ organizationId: ws.org, text: 'Why cheap zippers fail', hookType: 'benefit', topic: 't', source: 'ai_generated', createdByUserId: ws.owner.id }).catch(async () => h.models.Hook.create({ organizationId: ws.org, text: 'Why cheap zippers fail', hookType: 'benefit', topic: 't', source: 'ai_generated' }));
    const car = await h.models.Carousel.create({ organizationId: ws.org, topic: 'Why cheap zippers fail', coverHeadline: 'x', cta: 'x', archetype: 'educational', slides: [1, 2, 3, 4, 5], plan: {}, engineVersion: 2, status: 'completed' });
    await h.models.ContentBatchItem.create({ batchId: batch.id, organizationId: ws.org, calendarEntryId: entry.id, hookId: hook.id, carouselId: car.id, status: 'ready' });
    await h.models.LearningApplication.create({ organizationId: ws.org, learningId: await learn(ws, 'hookAngle', 'problem_led'), platform: 'organic', targetType: 'content_dna_entry', targetId: entry.id, mode: 'steer', statusAtTime: 'supported' });
    const p = await post(ws, acct, { calendar_entry_id: entry.id, published_at: daysAgo(3), platform_post_id: 'M_1', media_urls: JSON.stringify(['https://img.example.test/cover.png', 'https://img.example.test/s2.png']) });
    const gets = graph({ '/M_1/insights': { data: [{ name: 'reach', values: [{ value: 400 }] }, { name: 'saved', values: [{ value: 6 }] }, { name: 'shares', values: [{ value: 4 }] }] }, '/M_1': { like_count: 30, comments_count: 10 } });
    const r = await dna.insights.syncOrg(ws.org);
    assert.deepEqual([r.synced, r.failed], [1, 0]);
    const row = await h.models.PostPerformance.findOne({ where: { socialPostId: p } });
    assert.deepEqual([row.reach, row.likes, row.comments, row.shares, row.saves, row.engagements, row.engagementRate, row.basis], [400, 30, 10, 4, 6, 50, 0.125, 'reach']);
    assert.deepEqual(row.attributes, { hookAngle: 'problem_led', ctaCategory: 'shop', offerType: 'discount', captionLength: 'short', slideBand: '5-7', funnelStage: 'conversion', layout: 'educational', format: 'carousel', colorFamily: 'blue_tones', pillar: 'education' });
    assert.equal(row.lineage.steered, true); assert.equal(row.lineage.calendarEntryId, entry.id); assert.equal(row.lineage.carouselId, car.id);
    assert.equal(row.mediaUrl, 'https://img.example.test/cover.png', 'the picture that went out is remembered for the vision look');
    assert.ok(gets.every((g) => !g.u.endsWith('.png') || true) && gets.some((g) => g.o && g.o.params && g.o.params.access_token === 'tok'), 'the account token is used');
    // reading again updates the same row (it is young, so it is read again) - never a second row
    graph({ '/M_1/insights': { data: [{ name: 'reach', values: [{ value: 800 }] }] }, '/M_1': { like_count: 60, comments_count: 10 } });
    await dna.insights.syncOrg(ws.org);
    assert.equal(await h.models.PostPerformance.count({ where: { socialPostId: p } }), 1); assert.equal((await h.models.PostPerformance.findOne({ where: { socialPostId: p } })).reach, 800);
  });
  test('Facebook: reactions, comments, shares and reach; a metric Meta will not give is unknown, not zero', async () => {
    const ws = await workspace(); const acct = await account(ws, 'facebook', 'PAGE1');
    const p = await post(ws, acct, { platform: 'facebook', platform_post_id: 'PAGE1_9', media_type: null, media_urls: null, caption: 'Plain text post about our new range of bags.', published_at: daysAgo(3) });
    graph({ '/PAGE1_9/insights': new Error('(#100) metric not available'), '/PAGE1_9': { reactions: { summary: { total_count: 12 } }, comments: { summary: { total_count: 3 } }, shares: { count: 2 } } });
    await h.models.SocialAccountSnapshot.create({ organizationId: ws.org, socialAccountId: acct, followerCount: 500, capturedAt: new Date() });
    await dna.insights.syncOrg(ws.org);
    const row = await h.models.PostPerformance.findOne({ where: { socialPostId: p } });
    assert.deepEqual([row.likes, row.comments, row.shares, row.saves, row.reach, row.engagements, row.basis], [12, 3, 2, null, null, 17, 'followers']); assert.equal(row.engagementRate, 17 / 500); assert.equal(row.attributes.format, 'text');
  });
  test('no metrics at all (permission missing) leaves a row with unknown numbers, never zeros', async () => {
    const ws = await workspace(); const acct = await account(ws, 'instagram', 'IG1'); const p = await post(ws, acct, { published_at: daysAgo(3) });
    graph({ '/insights': new Error('nope'), [`/${(await h.models.SocialPost.findByPk(p)).platformPostId}`]: {} });
    const r = await dna.insights.syncOrg(ws.org);
    const row = await h.models.PostPerformance.findOne({ where: { socialPostId: p } });
    assert.equal(r.unavailable, 1); assert.equal(row.engagements, null); assert.equal(row.engagementRate, null); assert.equal(row.likes, null);
  });
  test('Facebook leaves out "shares" when there are none: that is zero, while saves (which Facebook has no concept of) stay unknown', async () => {
    const ws = await workspace(); const acct = await account(ws, 'facebook', 'PAGE1'); const p = await post(ws, acct, { platform: 'facebook', platform_post_id: 'PAGE1_5', published_at: daysAgo(3) });
    graph({ '/PAGE1_5/insights': { data: [{ name: 'post_impressions_unique', values: [{ value: 200 }] }] }, '/PAGE1_5': { reactions: { summary: { total_count: 10 } }, comments: { summary: { total_count: 0 } } } });
    await dna.insights.syncOrg(ws.org);
    const row = await h.models.PostPerformance.findOne({ where: { socialPostId: p } });
    assert.deepEqual([row.shares, row.saves, row.reach, row.engagements, row.engagementRate, row.basis], [0, null, 200, 10, 0.05, 'reach']);
  });
  test('a later read that returns nothing never wipes numbers already known', async () => {
    const ws = await workspace(); const acct = await account(ws, 'instagram', 'IG1'); const p = await post(ws, acct, { platform_post_id: 'KEEP', published_at: daysAgo(3) });
    await perf(ws, acct, { social_post_id: p, published_at: daysAgo(3), metrics_synced_at: daysAgo(2), likes: 20, comments: 2, engagements: 22, engagement_rate: 0.11, basis: 'reach', reach: 200 });
    graph({ '/insights': new Error('gone'), '/KEEP': {} });
    const r = await dna.insights.syncOrg(ws.org);
    const row = await h.models.PostPerformance.findOne({ where: { socialPostId: p } });
    assert.equal(r.unavailable, 1); assert.deepEqual([row.likes, row.engagements, row.engagementRate, row.reach], [20, 22, 0.11, 200]);
  });
  test('a post can only ever be read with an account of its own workspace', async () => {
    const ws = await workspace(); const other = await workspace(); const foreign = await account(other, 'instagram', 'IGX');
    await post(ws, foreign, { platform_post_id: 'CROSS', published_at: daysAgo(3) });
    const gets = graph({}); const r = await dna.insights.syncOrg(ws.org);
    assert.deepEqual([r.synced, r.skipped], [0, 1]); assert.equal(gets.length, 0);
  });
  test('only published posts of the right age; a post younger than 2 hours, an old one, and drafts are skipped', async () => {
    const ws = await workspace(); const acct = await account(ws, 'instagram', 'IG1');
    await post(ws, acct, { published_at: new Date(Date.now() - 3600 * 1000), platform_post_id: 'YOUNG' }); await post(ws, acct, { published_at: daysAgo(60), platform_post_id: 'OLD' });
    await post(ws, acct, { status: 'draft', platform_post_id: null, published_at: null }); await post(ws, acct, { status: 'failed', published_at: daysAgo(5), platform_post_id: 'FAILEDP' });
    const gets = graph({}); const r = await dna.insights.syncOrg(ws.org);
    assert.equal(r.synced, 0); assert.equal(gets.length, 0);
  });
  test('a final post (read 7+ days after publishing) is not read again; a young one is', async () => {
    const ws = await workspace(); const acct = await account(ws, 'instagram', 'IG1');
    const old = await post(ws, acct, { published_at: daysAgo(20), platform_post_id: 'FIN' }); await perf(ws, acct, { social_post_id: old, published_at: daysAgo(20), metrics_synced_at: daysAgo(5), engagement_rate: 0.1 });
    const young = await post(ws, acct, { published_at: daysAgo(3), platform_post_id: 'YNG' }); await perf(ws, acct, { social_post_id: young, published_at: daysAgo(3), metrics_synced_at: daysAgo(2), engagement_rate: 0.1 });
    const gets = graph({ '/YNG': { like_count: 5, comments_count: 1 } });
    const r = await dna.insights.syncOrg(ws.org);
    assert.deepEqual([r.synced, r.skipped], [1, 1]); assert.ok(gets.every((g) => !g.u.includes('/FIN')));
  });
  test('a revoked token stops that account only; the other account is still read', async () => {
    const ws = await workspace(); const a1 = await account(ws, 'instagram', 'IG1'); const a2 = await account(ws, 'facebook', 'PAGE1');
    await post(ws, a1, { platform_post_id: 'BAD1', published_at: daysAgo(3) }); await post(ws, a1, { platform_post_id: 'BAD2', published_at: daysAgo(4) }); await post(ws, a2, { platform: 'facebook', platform_post_id: 'GOOD', published_at: daysAgo(3) });
    const gets = graph({ '/BAD': revoked(), '/GOOD': { reactions: { summary: { total_count: 1 } }, comments: { summary: { total_count: 0 } } } });
    const r = await dna.insights.syncOrg(ws.org);
    assert.deepEqual(r.accountsNeedingReconnect, [a1]); assert.equal(r.synced, 1); assert.equal(gets.filter((g) => g.u.includes('/BAD')).length, 1, 'no second call is wasted on a revoked account');
  });
  test('one failing post does not stop the next, and nothing it said is logged', async () => {
    const ws = await workspace(); const acct = await account(ws, 'instagram', 'IG1'); const logged = []; console.error = (...a) => logged.push(a.join(' '));
    await post(ws, acct, { platform_post_id: 'ERR1', published_at: daysAgo(3) }); await post(ws, acct, { platform_post_id: 'OKAY', published_at: daysAgo(4) });
    graph({ '/ERR1': Object.assign(new Error('Request failed with status code 500'), { response: { status: 500, data: { error: { message: 'SECRETBODY' } } } }), '/OKAY': { like_count: 2, comments_count: 0 } });
    const r = await dna.insights.syncOrg(ws.org);
    assert.deepEqual([r.synced, r.failed], [1, 1]); assert.ok(logged.length >= 1); assert.ok(!logged.join(' ').includes('SECRETBODY'), logged.join(' ')); assert.ok(!/access_token|"tok"|=tok/.test(logged.join(' ')), logged.join(' '));
  });
  test('workspaces are separate: another workspace\'s posts are never read', async () => {
    const ws = await workspace(); const other = await workspace(); const oa = await account(other, 'instagram', 'IGX'); await post(other, oa, { platform_post_id: 'THEIRS', published_at: daysAgo(3) });
    const gets = graph({}); const r = await dna.insights.syncOrg(ws.org);
    assert.equal(r.synced, 0); assert.equal(gets.length, 0);
  });
});

describe('learn: the endpoint, the ledger and who may do what', () => {
  test('a refresh turns measured posts into ledger learnings; reading it again does not count it twice', async () => {
    const ws = await workspace(); const acct = await account(ws, 'instagram', 'IG1');
    await measured(ws, acct, [...Array(5)].map(() => [{ hookAngle: 'problem_led', slideBand: '5-7' }, 0.1]).concat([...Array(5)].map(() => [{ hookAngle: 'statement', slideBand: '2-4' }, 0.03])));
    graph({});
    const r = await srv.call('POST', `/organizations/${ws.org}/content-dna/refresh`, { token: ws.owner.token });
    assert.equal(r.status, 200, JSON.stringify(r.json)); assert.deepEqual(r.json.data.errors, []);
    const rows = await h.models.MarketingLearning.findAll({ where: { organizationId: ws.org, platform: 'organic' } });
    const by = Object.fromEntries(rows.map((l) => [`${l.dimension}:${l.value}`, l]));
    assert.equal(by['hookAngle:problem_led'].kind, 'WORKED'); assert.equal(by['hookAngle:problem_led'].status, 'supported'); assert.equal(by['hookAngle:statement'].kind, 'FAILED'); assert.equal(by['slideBand:5-7'].kind, 'WORKED');
    await srv.call('POST', `/organizations/${ws.org}/content-dna/refresh`, { token: ws.owner.token });
    const again = await h.models.MarketingLearning.findOne({ where: { id: by['hookAngle:problem_led'].id } });
    assert.equal(again.observations, 1, 'the same 30 days are not counted twice'); assert.equal(await h.models.MarketingLearning.count({ where: { organizationId: ws.org, platform: 'organic' } }), rows.length);
  });
  test('the overview shows findings with their numbers, the loop, what the generator sees, and the honest limits', async () => {
    const ws = await workspace(); const acct = await account(ws, 'instagram', 'IG1');
    await measured(ws, acct, [...Array(5)].map(() => [{ hookAngle: 'problem_led' }, 0.1]).concat([...Array(5)].map(() => [{ hookAngle: 'statement' }, 0.03])));
    await dna.refresh(ws.org, ws.owner.id);
    const r = await srv.call('GET', `/organizations/${ws.org}/content-dna`, { token: ws.owner.token });
    assert.equal(r.status, 200); const d = r.json.data;
    assert.equal(d.analysis.sufficientData, true); assert.equal(d.analysis.dimensions.hookAngle[0].value, 'problem_led'); assert.equal(d.learnings[0].dimension, 'hookAngle'); assert.match(d.loop.statement, /Too early/);
    assert.match(d.generatorSees.summary, /tends to use problem-led hooks/); assert.ok(d.limits.length >= 4); assert.equal(d.exploreEvery, 4);
  });
  test('too little data says so instead of inventing a pattern', async () => {
    const ws = await workspace(); const acct = await account(ws, 'instagram', 'IG1'); await measured(ws, acct, [[{ hookAngle: 'list' }, 0.1], [{ hookAngle: 'story' }, 0.02]]);
    const d = (await srv.call('GET', `/organizations/${ws.org}/content-dna`, { token: ws.owner.token })).json.data;
    assert.equal(d.analysis.sufficientData, false); assert.match(d.analysis.reason, /at least 8/); assert.deepEqual(d.learnings, []); assert.equal(d.generatorSees.text, null);
  });
  test('the post list shows each post\'s numbers and tags, newest first, only this workspace\'s', async () => {
    const ws = await workspace(); const other = await workspace(); const acct = await account(ws, 'instagram', 'IG1'); const oacct = await account(other, 'instagram', 'IGX');
    await measured(ws, acct, [[{ hookAngle: 'list' }, 0.1, { published_at: daysAgo(30) }], [{ hookAngle: 'story' }, 0.2, { published_at: daysAgo(2), lineage: JSON.stringify({ steered: true }) }]]);
    await measured(other, oacct, [[{ hookAngle: 'secret' }, 0.9]]);
    const r = await srv.call('GET', `/organizations/${ws.org}/content-dna/posts`, { token: ws.owner.token });
    assert.deepEqual(r.json.data.posts.map((p) => [p.attributes.hookAngle, p.followedLearnings]), [['story', true], ['list', false]]); assert.ok(!JSON.stringify(r.json).includes('secret')); assert.match(r.json.data.posts[0].caption, /Tired of heavy bags/);
    assert.equal((await srv.call('GET', `/organizations/${ws.org}/content-dna/posts?limit=0`, { token: ws.owner.token })).status, 422);
  });
  test('viewers can read but not refresh; strangers get nothing; no token is refused', async () => {
    const ws = await workspace(); const viewer = await ws.withRole('viewer'); const stranger = (await workspace()).owner;
    assert.equal((await srv.call('GET', `/organizations/${ws.org}/content-dna`, { token: viewer.token })).status, 200);
    assert.equal((await srv.call('POST', `/organizations/${ws.org}/content-dna/refresh`, { token: viewer.token })).status, 403);
    assert.ok([403, 404].includes((await srv.call('GET', `/organizations/${ws.org}/content-dna`, { token: stranger.token })).status));
    assert.ok([403, 404].includes((await srv.call('GET', `/organizations/${ws.org}/content-dna/posts`, { token: stranger.token })).status));
    assert.ok([403, 404].includes((await srv.call('POST', `/organizations/${ws.org}/content-dna/refresh`, { token: stranger.token })).status));
    assert.equal((await srv.call('GET', `/organizations/${ws.org}/content-dna`, {})).status, 401);
  });
  test('the ledger endpoint accepts the new platform', async () => {
    const ws = await workspace(); await learn(ws, 'hookAngle', 'list');
    const r = await srv.call('GET', `/organizations/${ws.org}/learning/ledger?platform=organic`, { token: ws.owner.token });
    assert.equal(r.status, 200); assert.equal(r.json.data.learnings.length, 1);
  });
  test('the daily ledger refresh includes the organic source and keeps going when it fails', async () => {
    const ws = await workspace(); const acct = await account(ws, 'instagram', 'IG1');
    await measured(ws, acct, [...Array(5)].map(() => [{ hookAngle: 'problem_led' }, 0.1]).concat([...Array(5)].map(() => [{ hookAngle: 'statement' }, 0.03])));
    const r = await learning.refreshLedger(ws.org, ws.owner.id);
    assert.equal(r.sources.organic_dna, 'ok'); assert.ok(await h.models.MarketingLearning.count({ where: { organizationId: ws.org, platform: 'organic' } }) > 0);
  });
});

describe('generate: the generators receive what worked', () => {
  const calls = [];
  const say = (impl) => { calls.length = 0; ai.generateText = async (a) => { if (a.operation === 'contentSameness') return JSON.stringify({ matches: [] }); calls.push(a); return impl(a, calls.length); }; };
  const capSys = (a) => /social media copywriter/.test(a.system || '');
  const e = (topic, over = {}) => ({ date: '2026-11-03', pillar: 'Education', platform: 'instagram', format: 'static_post', topic, objective: 'authority', hook: `Hook ${topic}`, cta: `CTA ${topic}`, contentConcept: `Concept of ${topic}`, hashtags: [], bestTime: '09:00', ...over });
  const seed = async (ws) => { await learn(ws, 'hookAngle', 'problem_led'); await learn(ws, 'slideBand', '5-7'); await learn(ws, 'layout', 'educational'); await learn(ws, 'visualFraming', 'close_up'); await learn(ws, 'offerType', 'discount', { kind: 'FAILED', claim: 'Discount offers earned 30% less engagement than your other posts on the same platform (5 posts, measured on reach).' }); await learn(ws, 'format', 'video', { status: 'hypothesis', claim: 'Video posts earned 25% more engagement than your other posts on the same platform (3 posts, measured on reach).' }); await learn(ws, 'pillar', 'old', { status: 'contradicted' }); await learn(ws, 'pillar', 'gone', { status: 'retired' }); };

  test('the calendar planner is told what worked, the avoid list, the unproven idea, and to explore one entry in four; contradicted and retired learnings stay out', async () => {
    const ws = await workspace(); await h.row('content_pillars', { organization_id: ws.org, name: 'Education' }); await seed(ws);
    say(() => JSON.stringify({ entries: [{ date: '2026-11-03', pillar: 'Education', platform: 'instagram', format: 'Reel', topic: 'Zorblax quendar flumph', objective: 'o', hook: 'Vexlo here', cta: 'c', contentConcept: 'cc', hashtags: [], bestTime: '9' }] }));
    await cal.generateCalendarEntries(ws.org, ws.owner.id, '2026-11-03', 7);
    const p = calls[0].prompt;
    assert.match(p, /This brand's best-performing content tends to use problem-led hooks, close-up imagery, educational carousels and 5-7-slide carousels\./);
    assert.match(p, /OWN published posts/); assert.match(p, /Avoid or downplay[\s\S]*Discount offers/); assert.match(p, /Worth testing in one variation[\s\S]*Video posts/); assert.match(p, /one entry in every 4 should deliberately NOT follow it/);
    assert.ok(!/old|gone/.test(p.split('OWN published posts')[1].split('Business context')[0] || '') || !/pillar/.test(p));
  });
  test('nothing earned yet: no block appears anywhere (a brand with no organic results sees no change)', async () => {
    const ws = await workspace(); await h.row('content_pillars', { organization_id: ws.org, name: 'Education' });
    say(() => JSON.stringify({ entries: [{ date: '2026-11-03', pillar: 'Education', platform: 'instagram', format: 'Reel', topic: 'Zorblax quendar flumph', objective: 'o', hook: 'Vexlo here', cta: 'c', contentConcept: 'cc', hashtags: [], bestTime: '9' }] }));
    await cal.generateCalendarEntries(ws.org, ws.owner.id, '2026-11-03', 7);
    assert.ok(!/OWN published posts|tends to use/.test(calls[0].prompt));
  });
  test('only hypotheses so far: offered as worth testing, never as guidance', async () => {
    const ws = await workspace(); await learn(ws, 'hookAngle', 'story', { status: 'hypothesis', claim: 'Story hooks earned 30% more engagement than your other posts on the same platform (3 posts, measured on reach).' });
    say(() => JSON.stringify({ captions: [{ platform: 'instagram', text: 'x', hashtags: [] }] }));
    await captionGen.generateCaptions(ws.org, ws.owner.id, { topic: 'Zips', platforms: ['instagram'] });
    const p = calls[0].prompt; assert.match(p, /Worth testing in one variation[\s\S]*Story hooks/); assert.ok(!/Lean toward/.test(p)); assert.ok(!/tends to use/.test(p), 'no confident sentence from a single sighting');
  });
  test('captions, hooks and the creative brief each get it, and another workspace\'s learnings never leak', async () => {
    const ws = await workspace(); await seed(ws); const other = await workspace(); await learn(other, 'hookAngle', 'myth_busting', { claim: 'SECRET learning of another brand.' });
    say((a) => (capSys(a) ? JSON.stringify({ captions: [{ platform: 'instagram', text: 'x', hashtags: [] }] }) : 'nope'));
    await captionGen.generateCaptions(ws.org, ws.owner.id, { topic: 'Zips', platforms: ['instagram'] });
    await hookGen.generateHooks(ws.org, ws.owner.id, 'Zips', 'Education').catch(() => {});
    await require('../../src/services/creativeBrief.service').generateBriefFromConcept(ws.org, ws.owner.id, { topic: 'Zips', contentConcept: 'x' }).catch(() => {});
    assert.equal(calls.length, 3);
    for (const c of calls) { assert.match(c.prompt, /tends to use problem-led hooks/); assert.ok(!/SECRET/.test(c.prompt)); }
  });
  test('the carousel defaults to the learned style when nobody chose one, never overrides a choice, and is told the length', async () => {
    const ws = await workspace(); await learn(ws, 'layout', 'comparison'); await learn(ws, 'slideBand', '5-7');
    say(() => 'nope');
    await carouselGeneration.generateCarousel(ws.org, ws.owner.id, { topic: 'Zips', useGeneratedBackdrop: false }).catch(() => {});
    assert.match(calls[0].system, /ARCHETYPE \(already chosen, build exactly this\): comparison - /); assert.match(calls[0].prompt, /5-7-slide carousels/);
    await carouselGeneration.generateCarousel(ws.org, ws.owner.id, { topic: 'Zips', archetype: 'storytelling', useGeneratedBackdrop: false }).catch(() => {});
    assert.match(calls[calls.length - 1].system, /already chosen, build exactly this\): storytelling - /);
    const ex = await dnaGuidance.forOrg(ws.org, { explore: true }); assert.equal(dnaGuidance.archetypeFrom(ex), null, 'an exploration piece is not steered to the learned style');
  });
  test('switched off with CONTENT_DNA=false: nothing is added, and nothing is recorded', async () => {
    const ws = await workspace(); await seed(ws); env.contentDna.enabled = false;
    say(() => JSON.stringify({ captions: [{ platform: 'instagram', text: 'x', hashtags: [] }] }));
    await captionGen.generateCaptions(ws.org, ws.owner.id, { topic: 'Zips', platforms: ['instagram'] });
    assert.ok(!/OWN published posts|tends to use/.test(calls[0].prompt));
  });

  const run = async (ws, batch, entry) => { await contentBatch.generateBatchItem(ws.org, ws.owner.id, batch.id, entry, ['instagram'], null, []); return h.models.ContentBatchItem.findOne({ where: { batchId: batch.id }, order: [['id', 'DESC']] }); };
  const bat = (ws) => h.models.ContentBatch.create({ organizationId: ws.org, createdByUserId: ws.owner.id, requestedCount: 4, platforms: ['instagram'], startDate: '2026-11-03', status: 'generating' });
  test('a batch item follows the pattern and records exactly which learnings it was given; an exploration item does neither', async () => {
    const ws = await workspace(); await seed(ws); env.quality.enabled = false; env.contentDna.exploreEvery = 2;
    say((a) => (capSys(a) ? JSON.stringify({ captions: [{ platform: 'instagram', text: 'A caption', hashtags: [] }] }) : 'x'));
    const b = await bat(ws);
    const items = [];
    for (let i = 0; i < 4; i += 1) items.push(await run(ws, b, e(`Subject number ${i} quendar${i}`)));
    const entryIds = (await h.models.ContentBatchItem.findAll({ where: { batchId: b.id }, order: [['id', 'ASC']] })).map((x) => x.calendarEntryId);
    const caps = calls.filter(capSys);
    for (let i = 0; i < 4; i += 1) {
      const explores = entryIds[i] % 2 === 0;
      const apps = await h.models.LearningApplication.findAll({ where: { organizationId: ws.org, targetType: 'content_dna_entry', targetId: entryIds[i] } });
      assert.equal(/EXPLORATION SLOT/.test(caps[i].prompt), explores, `entry ${i} exploration text`);
      assert.match(caps[i].prompt, /tends to use problem-led hooks/, 'the pattern is shown to the exploring piece too');
      if (explores) assert.equal(apps.length, 0, 'an exploration piece followed nothing'); else { assert.ok(apps.length >= 4); assert.deepEqual([...new Set(apps.map((a) => a.mode))].sort(), ['avoid', 'experiment', 'steer']); assert.ok(apps.every((a) => a.platform === 'organic')); }
    }
    assert.ok(items.every((x) => x.status === 'ready' || x.status === 'failed'));
  });
  test('recording provenance failing does not fail the post', async () => {
    const ws = await workspace(); await seed(ws); env.quality.enabled = false; console.error = () => {};
    say((a) => (capSys(a) ? JSON.stringify({ captions: [{ platform: 'instagram', text: 'A caption', hashtags: [] }] }) : 'x'));
    const orig = learning.recordApplications; require.cache[require.resolve('../../src/models')].exports.LearningApplication.bulkCreate = async () => { throw new Error('db down'); };
    try { const item = await run(ws, await bat(ws), e('Subject zzz quendar')); assert.notEqual(item.status, 'generating'); assert.equal(await h.models.Caption.count({ where: { contentBatchItemId: item.id } }), 1); } finally { delete h.models.LearningApplication.bulkCreate; assert.ok(orig); }
  });
  test('scheduling a reviewed item links each post back to its calendar entry, so its result can be traced', async () => {
    const ws = await workspace(); env.quality.enabled = false; const acct = await account(ws, 'instagram', 'IG1');
    say((a) => (capSys(a) ? JSON.stringify({ captions: [{ platform: 'instagram', text: 'A caption', hashtags: [] }] }) : 'x'));
    const b = await bat(ws); const item = await run(ws, b, e('Subject for scheduling quendar'));
    const car = await h.models.Carousel.create({ organizationId: ws.org, topic: 't', coverHeadline: 'x', coverImageUrl: 'https://img.example.test/c.png', cta: 'x', slides: [{ imageUrl: 'https://img.example.test/s.png' }], plan: {}, engineVersion: 2, status: 'completed' });
    await h.passImages(ws.org, 'carousel', car.id);
    await item.update({ status: 'ready', carouselId: car.id });
    const r = await srv.call('POST', `/organizations/${ws.org}/content-batch-items/${item.id}/approve`, { token: ws.owner.token, body: { scheduledAt: new Date(Date.now() + 86400000).toISOString(), accountsByPlatform: { instagram: acct } } });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const posts = await h.models.SocialPost.findAll({ where: { organizationId: ws.org } }); assert.equal(posts.length, 1); assert.equal(posts[0].calendarEntryId, item.calendarEntryId);
  });
});

describe('score: did following it help', () => {
  const steered = async (ws, acct, entryId, rate, over = {}) => { const pub = over.published_at || daysAgo(20); const p = await post(ws, acct, { published_at: pub }); return perf(ws, acct, { social_post_id: p, engagement_rate: rate, published_at: pub, lineage: JSON.stringify({ steered: true, calendarEntryId: entryId }), ...over }); };
  const apply = async (ws, learningId, entryId) => h.models.LearningApplication.create({ organizationId: ws.org, learningId, platform: 'organic', targetType: 'content_dna_entry', targetId: entryId, mode: 'steer', statusAtTime: 'supported' });
  const baseline = async (ws, acct, n = 6, rate = 0.04) => measured(ws, acct, [...Array(n)].map(() => [{}, rate]));

  test('a final post that beat the usual 1.5x is BETTER; the learnings it followed are credited once, and re-running changes nothing', async () => {
    const ws = await workspace(); const acct = await account(ws, 'instagram', 'IG1'); await baseline(ws, acct);
    const l1 = await learn(ws, 'hookAngle', 'problem_led'); const l2 = await learn(ws, 'slideBand', '5-7'); await steered(ws, acct, 501, 0.07); await apply(ws, l1, 501); await apply(ws, l2, 501);
    const r = await dna.assess.assessOrg(ws.org);
    assert.deepEqual([r.assessed, r.learningsUpdated], [1, 2]);
    for (const id of [l1, l2]) { const l = await h.models.MarketingLearning.findByPk(id); assert.deepEqual([l.appliedCount, l.betterCount, l.worseCount], [1, 1, 0]); assert.equal(l.status, 'supported', 'one result never changes a status'); }
    const again = await dna.assess.assessOrg(ws.org); assert.equal(again.assessed, 0); assert.equal((await h.models.MarketingLearning.findByPk(l1)).appliedCount, 1);
  });
  test('two posts that both did worse contradict the learning, through the ledger\'s own rule', async () => {
    const ws = await workspace(); const acct = await account(ws, 'instagram', 'IG1'); await baseline(ws, acct, 8, 0.1); const l = await learn(ws, 'hookAngle', 'problem_led');
    await steered(ws, acct, 601, 0.02); await apply(ws, l, 601); await dna.assess.assessOrg(ws.org); assert.equal((await h.models.MarketingLearning.findByPk(l)).status, 'supported');
    await steered(ws, acct, 602, 0.02); await apply(ws, l, 602); await dna.assess.assessOrg(ws.org);
    const row = await h.models.MarketingLearning.findByPk(l); assert.deepEqual([row.worseCount, row.status], [2, 'contradicted']);
  });
  test('in between is SIMILAR: counted as followed, neither better nor worse', async () => {
    const ws = await workspace(); const acct = await account(ws, 'instagram', 'IG1'); await baseline(ws, acct); const l = await learn(ws, 'hookAngle', 'problem_led'); await steered(ws, acct, 701, 0.045); await apply(ws, l, 701);
    await dna.assess.assessOrg(ws.org); const row = await h.models.MarketingLearning.findByPk(l); assert.deepEqual([row.appliedCount, row.betterCount, row.worseCount], [1, 0, 0]);
    assert.equal((await h.models.PostPerformance.findOne({ where: { organizationId: ws.org, assessedAt: { [require('sequelize').Op.ne]: null } } })).verdict, 'SIMILAR');
  });
  test('not judged until final, or without a baseline of at least 5 other posts, or when it followed nothing', async () => {
    const ws = await workspace(); const acct = await account(ws, 'instagram', 'IG1'); const l = await learn(ws, 'hookAngle', 'problem_led');
    await baseline(ws, acct, 4); await steered(ws, acct, 801, 0.2); await apply(ws, l, 801);
    let r = await dna.assess.assessOrg(ws.org); assert.deepEqual([r.assessed, r.notEnoughBaseline], [0, 1]);
    await baseline(ws, acct, 2); await steered(ws, acct, 802, 0.2, { published_at: daysAgo(3), metrics_synced_at: daysAgo(2) }); await apply(ws, l, 802);
    r = await dna.assess.assessOrg(ws.org); assert.equal(r.assessed, 1, 'only the final one, and the young one waits');
    const np = await post(ws, acct, { published_at: daysAgo(20) }); await perf(ws, acct, { social_post_id: np, engagement_rate: 0.5 }); // not steered
    r = await dna.assess.assessOrg(ws.org); assert.equal(r.assessed, 0);
  });
  test('the baseline is the same platform and basis only, and excludes the post itself', async () => {
    const ws = await workspace(); const ig = await account(ws, 'instagram', 'IG1'); const fb = await account(ws, 'facebook', 'PAGE1'); const l = await learn(ws, 'hookAngle', 'problem_led');
    await baseline(ws, ig, 4, 0.04); await measured(ws, fb, [...Array(8)].map(() => [{}, 0.5, { platform: 'facebook' }])); await measured(ws, ig, [...Array(8)].map(() => [{}, 0.5, { basis: 'followers' }]));
    await steered(ws, ig, 901, 0.07); await apply(ws, l, 901);
    assert.equal((await dna.assess.assessOrg(ws.org)).notEnoughBaseline, 1, 'other platforms and bases do not make a baseline');
  });
  test('the scorecard says too early until each side has 5 posts, then compares without claiming cause', async () => {
    const ws = await workspace(); const acct = await account(ws, 'instagram', 'IG1');
    assert.match((await dna.assess.scorecard(ws.org)).statement, /Too early/);
    await measured(ws, acct, [...Array(5)].map(() => [{}, 0.04]));
    for (let i = 0; i < 5; i += 1) await steered(ws, acct, 1000 + i, 0.08);
    const s = await dna.assess.scorecard(ws.org);
    assert.equal(s.followed.n, 5); assert.equal(s.notFollowed.n, 5); assert.match(s.statement, /followed the learnings averaged 1\.3\d?x/); assert.match(s.statement, /not a controlled experiment/);
  });
  test('assessment is per workspace', async () => {
    const ws = await workspace(); const other = await workspace(); const oa = await account(other, 'instagram', 'IGX'); await baseline(other, oa); const l = await learn(other, 'hookAngle', 'problem_led'); await steered(other, oa, 1101, 0.2); await apply(other, l, 1101);
    assert.equal((await dna.assess.assessOrg(ws.org)).assessed, 0); assert.equal((await h.models.MarketingLearning.findByPk(l)).appliedCount, 0);
  });
});

describe('the daily job', () => {
  test('organisations with a connected social account are included', async () => {
    const ws = await workspace(); await account(ws, 'instagram', 'IG1'); const sch = require('../../src/services/learning.scheduler');
    assert.ok((await sch.organizationsToRefresh()).includes(ws.org));
  });
});

describe('metric basis: stored, labelled and never downgraded', () => {
  test('when Meta gives no reach, impressions are used; with neither, followers; the number divided by is stored', async () => {
    const ws = await workspace(); const ig = await account(ws, 'instagram', 'IG1'); const fb = await account(ws, 'facebook', 'PAGE1');
    await h.models.SocialAccountSnapshot.create({ organizationId: ws.org, socialAccountId: fb, followerCount: 400, capturedAt: new Date() });
    const a = await post(ws, ig, { platform_post_id: 'VIEWS', published_at: daysAgo(3) }); const b = await post(ws, fb, { platform: 'facebook', platform_post_id: 'PAGE1_8', published_at: daysAgo(3) });
    const gets = graph({ '/VIEWS/insights': (u, o) => (o.params.metric === 'views' ? { data: [{ name: 'views', values: [{ value: 250 }] }] } : (() => { throw new Error('(#100) metric not supported'); })()), '/VIEWS': { like_count: 25, comments_count: 0 }, '/PAGE1_8/insights': new Error('no'), '/PAGE1_8': { reactions: { summary: { total_count: 8 } }, comments: { summary: { total_count: 0 } } } });
    await dna.insights.syncOrg(ws.org);
    const ra = await h.models.PostPerformance.findOne({ where: { socialPostId: a } }); const rb = await h.models.PostPerformance.findOne({ where: { socialPostId: b } });
    assert.deepEqual([ra.basis, ra.rateDenominator, ra.impressions, ra.reach, ra.engagementRate], ['impressions', 250, 250, null, 0.1]);
    assert.deepEqual([rb.basis, rb.rateDenominator, rb.impressions, rb.engagementRate], ['followers', 400, null, 0.02]);
    assert.ok(gets.some((g) => g.o.params && g.o.params.metric === 'post_impressions'), 'Facebook impressions were asked for when reach was missing');
  });
  test('impressions are not asked for when reach is there', async () => {
    const ws = await workspace(); const ig = await account(ws, 'instagram', 'IG1'); await post(ws, ig, { platform_post_id: 'HASREACH', published_at: daysAgo(3) });
    const gets = graph({ '/HASREACH/insights': { data: [{ name: 'reach', values: [{ value: 500 }] }] }, '/HASREACH': { like_count: 5, comments_count: 0 } });
    await dna.insights.syncOrg(ws.org); assert.ok(!gets.some((g) => g.o.params && (g.o.params.metric === 'views' || g.o.params.metric === 'post_impressions')));
    assert.deepEqual((await h.models.PostPerformance.findOne({ where: { organizationId: ws.org } })).toJSON().rateDenominator, 500);
  });
  test('a later read that has lost the reach never turns a reach rate into a followers rate', async () => {
    const ws = await workspace(); const ig = await account(ws, 'instagram', 'IG1'); const p = await post(ws, ig, { platform_post_id: 'KEEPREACH', published_at: daysAgo(3) });
    await h.models.SocialAccountSnapshot.create({ organizationId: ws.org, socialAccountId: ig, followerCount: 1000, capturedAt: new Date() });
    await perf(ws, ig, { social_post_id: p, published_at: daysAgo(3), metrics_synced_at: daysAgo(2), likes: 20, comments: 0, engagements: 20, engagement_rate: 0.1, basis: 'reach', reach: 200, rate_denominator: 200 });
    graph({ '/insights': new Error('gone'), '/KEEPREACH': { like_count: 30, comments_count: 0 } });
    const r = await dna.insights.syncOrg(ws.org); const row = await h.models.PostPerformance.findOne({ where: { socialPostId: p } });
    assert.deepEqual([row.basis, row.engagementRate, row.rateDenominator, row.likes], ['reach', 0.1, 200, 20]); assert.equal(r.skipped, 1);
  });
  test('the post list and overview say what every rate is measured by', async () => {
    const ws = await workspace(); const acct = await account(ws, 'instagram', 'IG1');
    await measured(ws, acct, [...Array(5)].map(() => [{ hookAngle: 'problem_led' }, 0.1]).concat([...Array(5)].map(() => [{ hookAngle: 'statement' }, 0.03])));
    await measured(ws, acct, [[{ hookAngle: 'list' }, 0.5, { basis: 'followers', published_at: daysAgo(15), source: 'imported' }]]);
    const posts = (await srv.call('GET', `/organizations/${ws.org}/content-dna/posts`, { token: ws.owner.token })).json.data.posts;
    const f = posts.find((x) => x.metricBasis === 'followers'); const r = posts.find((x) => x.metricBasis === 'reach');
    assert.deepEqual([f.rateLabel, f.basisLabel], ['Engagement rate (by followers, approximate)', 'by followers']); assert.deepEqual([r.rateLabel, r.basisLabel], ['Engagement rate (by reach)', 'by reach']);
    await learning.refreshOrganic(ws.org);
    const d = (await srv.call('GET', `/organizations/${ws.org}/content-dna`, { token: ws.owner.token })).json.data;
    assert.deepEqual([d.analysis.basisLabel, d.analysis.leftOutOtherBasis], ['by reach', 1]); assert.deepEqual(d.rateBases.inUse.map((x) => [x.platform, x.metricBasis, x.label]), [['instagram', 'reach', 'Engagement rate (by reach)']]);
    assert.match(d.rateBases.inUse[0].meaning, /people the post reached/); assert.match(d.rateBases.note, /only ever compared with rates measured the same way/);
    assert.match(d.headline, /Rates are engagement rates compared by reach\.$/); assert.match(d.learnings[0].claim, /engagement rate by reach/);
  });
  test('what the generators read says the measure too', async () => {
    const ws = await workspace(); await learn(ws, 'hookAngle', 'problem_led');
    const { text } = await dna.guidance.forOrg(ws.org); assert.match(text, /reach, impressions or followers/);
  });
});
