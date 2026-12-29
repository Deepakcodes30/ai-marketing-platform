// The image quality gate: versions, manual approval, audit trail, and every road out of the app. No network: platform and AI calls are stubbed.
const h = require('../helpers/db');
const { start } = require('../helpers/http');
const { test, describe, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const axios = require('axios');
const gate = require('../../src/services/assetGate.service');
const approvals = require('../../src/services/assetApproval.service');
const social = require('../../src/services/socialPost.service');
const builder = require('../../src/services/campaignBuilder.service');
const ai = require('../../src/services/ai');
const { encrypt } = require('../../src/utils/tokenEncryption.util');
const creatives = require('../../src/services/creativeGeneration.service');
const storage = require('../../src/services/storage');
const imageProvider = require('../../src/services/image');
const { Creative, Carousel, SocialPost, MediaAssetVersion, MediaAssetApproval } = h.models;

let api;
const real = { img: imageProvider.generateImage, save: storage.saveFile, gen: ai.generateText, get: axios.get, post: axios.post };
before(async () => { api = await start(); });
afterEach(() => { ai.generateText = real.gen; imageProvider.generateImage = real.img; storage.saveFile = real.save; axios.get = real.get; axios.post = real.post; });
after(async () => { await api.close(); await h.sequelize.close(); });

const UNJUDGED = null;
const WEAK = { review: { status: 'ok', issues: ['low_quality'], score: 4 } };
const FAILED = { review: { status: 'ok', issues: ['distorted'], score: 2 } };

const world = async (quality = UNJUDGED) => {
  const ws = await h.makeWorkspace();
  const acct = await h.row('social_accounts', { organization_id: ws.org, platform: 'instagram', platform_account_id: `P${h.unique()}`, account_name: 'ig', access_token: encrypt('T'), connected_by_user_id: ws.owner.id });
  const c = await Creative.create({ organizationId: ws.org, creativeType: 'social_post', prompt: 'p', aspectRatio: '1:1', status: 'completed', imageUrl: `https://img.example.test/${h.unique()}.png`, quality });
  const version = async () => (await gate.statesFor(ws.org, 'creative', c.id))[0];
  return { ws, acct, c, version };
};
const post = (w, body) => api.call('POST', `/organizations/${w.ws.org}/social-posts/publish-source`, { token: w.ws.owner.token, body: { sourceType: 'creative', sourceId: w.c.id, accountIds: [w.acct], ...body } });
const later = () => new Date(Date.now() + 86400000).toISOString();
const act = (w, id, action, token = w.ws.owner.token) => api.call('POST', `/organizations/${w.ws.org}/asset-reviews/${id}/${action}`, { token });

describe('states and approval', () => {
  test('an existing creative without a completed review is unjudged and not eligible', async () => {
    const w = await world();
    const v = await w.version();
    assert.equal(v.state, 'unjudged'); assert.equal(v.eligible, false); assert.deepEqual(v.reasons, ['never_reviewed']);
  });

  test('approval unblocks it, is recorded in the audit trail, and never changes the state to passed', async () => {
    const w = await world(WEAK);
    const v = await w.version();
    const r = await act(w, v.versionId, 'approve');
    assert.equal(r.status, 200, r.text);
    assert.equal(r.json.data.asset.state, 'needs_review'); assert.equal(r.json.data.asset.eligible, true); assert.equal(r.json.data.asset.approval.userId, w.ws.owner.id);
    const [log] = await MediaAssetApproval.findAll({ where: { organizationId: w.ws.org } });
    assert.deepEqual([log.userId, log.assetId, log.version, log.action, log.qualityState], [w.ws.owner.id, w.c.id, 1, 'approved', 'needs_review']);
    assert.deepEqual(log.findings.reasons, ['low_quality']); assert.ok(log.createdAt);
    await Creative.destroy({ where: { id: w.c.id } });
    assert.equal(await MediaAssetApproval.count({ where: { organizationId: w.ws.org } }), 1, 'history survives deletion');
  });

  test('a failed image cannot be approved', async () => {
    const w = await world(FAILED);
    const r = await act(w, (await w.version()).versionId, 'approve');
    assert.equal(r.status, 422); assert.equal(r.json.error.code, 'ASSET_FAILED');
    assert.equal(await MediaAssetApproval.count({ where: { organizationId: w.ws.org } }), 0);
  });

  test('a changed image is a new version: the old approval does not carry over and cannot be reused', async () => {
    const w = await world();
    const v1 = await w.version();
    await act(w, v1.versionId, 'approve');
    await w.c.update({ imageUrl: 'https://img.example.test/revised.png' });
    const v2 = await w.version();
    assert.equal(v2.version, 2); assert.equal(v2.eligible, false); assert.equal(v2.approval, null);
    const r = await act(w, v1.versionId, 'approve');
    assert.equal(r.status, 409); assert.equal(r.json.error.code, 'ASSET_VERSION_OUTDATED');
  });

  test('withdrawing blocks it again', async () => {
    const w = await world();
    const { versionId } = await w.version();
    await act(w, versionId, 'approve'); await act(w, versionId, 'withdraw');
    assert.equal((await w.version()).eligible, false);
    assert.equal(await MediaAssetApproval.count({ where: { organizationId: w.ws.org } }), 2);
  });

  test('viewers and other organisations cannot approve', async () => {
    const w = await world(); const other = await world();
    const { versionId } = await w.version();
    const viewer = await w.ws.withRole('viewer');
    assert.equal((await act(w, versionId, 'approve', viewer.token)).status, 403);
    assert.ok([403, 404].includes((await act(w, versionId, 'approve', other.ws.owner.token)).status));
    assert.equal((await act(other, versionId, 'approve')).status, 404);
    assert.equal(await MediaAssetApproval.count({ where: { versionId } }), 0);
  });

  test('one carousel slide is approved on its own; one blocked slide blocks the carousel', async () => {
    const w = await world();
    const car = await Carousel.create({ organizationId: w.ws.org, topic: 't', status: 'completed', coverImageUrl: 'https://img.example.test/k0.png', slides: [{ imageUrl: 'https://img.example.test/k1.png' }] });
    const [cover, slide] = await gate.statesFor(w.ws.org, 'carousel', car.id);
    await act(w, cover.versionId, 'approve');
    const after_ = await gate.statesFor(w.ws.org, 'carousel', car.id);
    assert.deepEqual(after_.map((x) => x.eligible), [true, false]);
    await assert.rejects(() => gate.assertEligible(w.ws.org, [{ sourceType: 'carousel', sourceId: car.id }]), (e) => e.code === 'ASSET_NOT_APPROVED' && e.details.blocked[0].versionId === slide.versionId);
    await act(w, slide.versionId, 'approve');
    await gate.assertEligible(w.ws.org, [{ sourceType: 'carousel', sourceId: car.id }]);
  });

  test('retrying an unavailable review updates the state, keeps the version and spends no credits', async () => {
    const w = await world({ review: { status: 'unavailable', reason: 'error' } });
    const v = await w.version();
    const png = await require('sharp')({ create: { width: 8, height: 8, channels: 3, background: '#888' } }).png().toBuffer();
    axios.get = async () => ({ data: png });
    const cap = ai.capabilities; const had = cap.vision; cap.vision = true;
    ai.generateText = async () => JSON.stringify({ issues: [], score: 5 });
    const ledger = async () => (await h.sequelize.query('SELECT COUNT(*) n FROM credit_ledger_entries WHERE organization_id = ?', { replacements: [w.ws.org] }).catch(() => [[{ n: 0 }]]))[0][0].n;
    const spent = await ledger();
    const r = await act(w, v.versionId, 'retry');
    cap.vision = had;
    assert.equal(r.status, 200, r.text);
    assert.equal(r.json.data.asset.state, 'passed'); assert.equal(r.json.data.asset.version, 1); assert.equal(await ledger(), spent);
  });
});

describe('nothing blocked leaves the app', () => {
  test('publish now and scheduling are refused for unjudged, needs_review and failed, with no platform call and no post', async () => {
    for (const quality of [UNJUDGED, WEAK, FAILED]) {
      const w = await world(quality);
      let calls = 0; axios.post = async () => { calls += 1; return { data: {} }; };
      for (const body of [{}, { scheduledAt: later() }]) {
        const r = await post(w, body);
        assert.equal(r.status, 422, r.text); assert.equal(r.json.error.code, 'ASSET_NOT_APPROVED');
      }
      assert.equal(calls, 0); assert.equal(await SocialPost.count({ where: { organizationId: w.ws.org } }), 0);
    }
  });

  test('a scheduled post whose image changed returns to draft at its time, without counting as a failure', async () => {
    const w = await world();
    await act(w, (await w.version()).versionId, 'approve');
    const r = await post(w, { scheduledAt: later() });
    assert.equal(r.status, 201, r.text);
    await w.c.update({ imageUrl: 'https://img.example.test/changed.png' });
    const saved = await SocialPost.findOne({ where: { organizationId: w.ws.org } });
    await saved.update({ scheduledAt: new Date(Date.now() - 1000) });
    let calls = 0; axios.post = async () => { calls += 1; return { data: {} }; };
    await social.autoPublishDuePost(saved);
    await saved.reload();
    assert.deepEqual([saved.status, saved.scheduledAt, calls], ['draft', null, 0]); assert.match(saved.holdReason, /changed/); assert.equal(saved.errorMessage, null);
  });

  test('a post scheduled before this change (no stored references) is checked from its image address', async () => {
    const w = await world();
    const legacy = await SocialPost.create({ organizationId: w.ws.org, socialAccountId: w.acct, platform: 'instagram', mediaUrls: [w.c.imageUrl], mediaType: 'image', status: 'scheduled', approvalStatus: 'approved', scheduledAt: new Date(Date.now() - 1000), createdByUserId: w.ws.owner.id });
    await social.autoPublishDuePost(legacy);
    await legacy.reload();
    assert.equal(legacy.status, 'draft'); assert.match(legacy.holdReason, /unjudged/);
  });

  test('a Meta draft with an unreviewed image creates nothing on Meta', async () => {
    const ws = await h.makeWorkspace();
    const basics = await h.makeMetaBasics(ws.org, ws.owner.id);
    await Creative.update({ quality: null }, { where: { id: basics.creative } });
    const draft = await h.makeMetaDraft({ org: ws.org, owner: ws.owner, basics, sets: 1, ads: 1 });
    let calls = 0; const inner = axios.post; axios.post = async (...a) => { calls += 1; return inner(...a); };
    await assert.rejects(() => builder.approveDraft(ws.org, ws.owner.id, draft), (e) => e.code === 'ASSET_NOT_APPROVED' && /Nothing was created on Meta/.test(e.message));
    assert.equal(calls, 0);
    axios.post = inner;
  });

  test('uploading a byte-identical copy of a failed image is refused', async () => {
    const w = await world(FAILED);
    const buffer = Buffer.from('failed-picture');
    await gate.record(w.ws.org, gate.creativeItem(w.c), buffer);
    await assert.rejects(() => gate.assertUploadsAllowed(w.ws.org, [{ buffer }]), (e) => e.code === 'ASSET_NOT_APPROVED');
    await gate.assertUploadsAllowed(w.ws.org, [{ buffer: Buffer.from('other') }]);
    assert.ok(await MediaAssetVersion.findOne({ where: { organizationId: w.ws.org, qualityState: 'failed' } }));
  });
});

describe('every single-image path is reviewed', () => {
  const stub = async (answer) => {
    const png = await require('sharp')({ create: { width: 64, height: 64, channels: 3, background: '#357' } }).png().toBuffer();
    imageProvider.generateImage = async () => png;
    storage.saveFile = async (b, { filename }) => ({ url: `https://files.example.test/creatives/${filename}` });
    axios.get = async () => ({ data: png });
    const seen = [];
    ai.generateText = async (a) => { if (a.operation !== 'socialPostReview') return '{}'; seen.push(a); if (!answer) throw new Error('vision down'); return JSON.stringify(answer); };
    return { seen, png };
  };
  const withVision = async (fn) => { const had = ai.capabilities.vision; ai.capabilities.vision = true; try { await fn(); } finally { ai.capabilities.vision = had; } };

  test('plain generate, regenerate and revise are each reviewed once; a new version drops the approval', () => withVision(async () => {
    const ws = await h.makeWorkspace();
    const { seen, png } = await stub({ issues: [], score: 3 });
    const [c] = await creatives.generateCreative(ws.org, ws.owner.id, { creativeType: 'social_post', prompt: 'a bottle on a desk', includeLogo: false }, [{ buffer: png, mimetype: 'image/png', originalname: 'p.png', size: png.length }]);
    assert.equal(c.status, 'completed', c.errorMessage);
    let [v] = await gate.statesFor(ws.org, 'creative', c.id);
    assert.equal(v.state, 'needs_review');
    const made = seen.length;
    await approvals.approve(ws.org, ws.owner.id, v.versionId);
    await creatives.regenerateCreative(ws.org, ws.owner.id, c.id);
    [v] = await gate.statesFor(ws.org, 'creative', c.id);
    assert.deepEqual([v.version, v.eligible, seen.length], [2, false, made + 1]);
    await creatives.reviseCreative(ws.org, ws.owner.id, c.id, 'make it brighter');
    [v] = await gate.statesFor(ws.org, 'creative', c.id);
    assert.deepEqual([v.version, seen.length], [3, made + 2]);
    assert.equal(seen.at(-1).images.length, 2, 'the revision is compared with the original product photo');
  }));

  test('with the vision service down generation still succeeds and is unjudged', () => withVision(async () => {
    const ws = await h.makeWorkspace();
    const { png } = await stub(null);
    const [c] = await creatives.generateCreative(ws.org, ws.owner.id, { creativeType: 'social_post', prompt: 'a bottle', includeLogo: false }, [{ buffer: png, mimetype: 'image/png', originalname: 'p.png', size: png.length }]);
    assert.equal(c.status, 'completed', c.errorMessage);
    const [v] = await gate.statesFor(ws.org, 'creative', c.id);
    assert.deepEqual([v.state, v.reasons, v.eligible], ['unjudged', ['review_unavailable'], false]);
  }));
});

describe('held posts list', () => {
  test('shows scheduled posts that would be held and ones already moved to drafts, and clears once approved', async () => {
    const w = await world();
    await SocialPost.create({ organizationId: w.ws.org, socialAccountId: w.acct, platform: 'instagram', mediaUrls: [w.c.imageUrl], mediaType: 'image', status: 'scheduled', approvalStatus: 'approved', scheduledAt: new Date(Date.now() + 86400000), createdByUserId: w.ws.owner.id });
    const list = async () => (await api.call('GET', `/organizations/${w.ws.org}/asset-reviews/held-posts`, { token: w.ws.owner.token })).json.data.posts;
    let [p] = await list();
    assert.deepEqual([p.status, p.blocked[0].state, p.sources], ['scheduled', 'unjudged', [{ sourceType: 'creative', sourceId: w.c.id }]]);
    await act(w, (await w.version()).versionId, 'approve');
    assert.deepEqual(await list(), []);
    const other = await world();
    assert.equal((await api.call('GET', `/organizations/${w.ws.org}/asset-reviews/held-posts`, { token: other.ws.owner.token })).status, 404);
  });
});
