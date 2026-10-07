const h = require('../helpers/db');
const fake = require('../helpers/fakeMeta');
const { test, describe, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const b = require('../../src/services/campaignBuilder.service');

let meta;
afterEach(() => { if (meta) meta.restore(); meta = null; });
after(() => h.sequelize.close());

const setup = async (opts = {}) => {
  const ws = await h.makeWorkspace();
  const basics = await h.makeMetaBasics(ws.org, ws.owner.id);
  const draft = await h.makeMetaDraft({ org: ws.org, owner: ws.owner, basics });
  meta = fake.create({ eligiblePages: [basics.pagePlatformId], ...opts });
  return { ws, basics, draft };
};
const approve = (c) => b.approveDraft(c.ws.org, c.ws.owner.id, c.draft);
const COUNTS = { campaigns: 1, adsets: 2, adcreatives: 4, ads: 4 };

describe('duplicate approval', () => {
  test('approving twice in a row creates one campaign and replays the same result', async () => {
    const c = await setup();
    const first = await approve(c);
    const second = await approve(c);
    assert.deepEqual(meta.counts(), COUNTS);
    assert.equal(second.metaCampaignId, first.metaCampaignId);
  });

  test('five clicks at the same instant create one campaign', async () => {
    const c = await setup({ latencyMs: 15 });
    const results = await Promise.allSettled(Array.from({ length: 5 }, () => approve(c)));
    assert.deepEqual(meta.counts(), COUNTS, 'exactly one of everything');
    assert.ok(results.some((r) => r.status === 'fulfilled'), 'at least one caller got the real result');
    for (const r of results.filter((x) => x.status === 'rejected')) assert.equal(r.reason.code, 'OPERATION_IN_PROGRESS', 'the others are told it is in progress, nothing else');
  });

  test('after the concurrent burst, a later approval just replays', async () => {
    const c = await setup({ latencyMs: 10 });
    await Promise.allSettled(Array.from({ length: 4 }, () => approve(c)));
    const posts = meta.state.posts.length;
    await approve(c);
    assert.equal(meta.state.posts.length, posts, 'no further requests to Meta');
  });

  test('two different drafts approved together do not interfere', async () => {
    const c = await setup({ latencyMs: 10 });
    const second = await h.makeMetaDraft({ org: c.ws.org, owner: c.ws.owner, basics: c.basics });
    await Promise.all([approve(c), b.approveDraft(c.ws.org, c.ws.owner.id, second)]);
    assert.equal(meta.count('campaigns'), 2);
  });

  test('one organisation cannot replay another organisation\'s approval', async () => {
    const c = await setup();
    await approve(c);
    const other = await h.makeWorkspace();
    await assert.rejects(() => b.approveDraft(other.org, other.owner.id, c.draft), (e) => e.statusCode === 404);
    assert.equal(meta.count('campaigns'), 1);
  });
});

describe('a failure part-way through never leaves duplicates (crash matrix)', () => {
  const TOTAL_WRITES = 1 + 2 + 4 + 4; // campaign, ad sets, creatives, ads
  const modes = ['rejected', 'never-landed', 'lost-response'];

  // Simulates what a real crash leaves behind: the idempotency record still "pending" and old, and any attempt that began long enough ago to be past the settle window.
  const makeItLookLikeAnOldCrash = async (c) => {
    await h.sequelize.query("UPDATE idempotency_keys SET status = 'pending', updated_at = NOW() - INTERVAL 10 MINUTE WHERE `key` LIKE ?", { replacements: [`%approve-${c.ws.org}-${c.draft}`] });
    await h.sequelize.query('UPDATE campaign_drafts SET meta_create_started_at = meta_create_started_at - INTERVAL 5 MINUTE WHERE id = ?', { replacements: [c.draft] });
    await h.sequelize.query('UPDATE campaign_draft_ad_sets SET meta_create_started_at = meta_create_started_at - INTERVAL 5 MINUTE WHERE campaign_draft_id = ?', { replacements: [c.draft] });
    await h.sequelize.query('UPDATE campaign_draft_ads SET meta_creative_started_at = meta_creative_started_at - INTERVAL 5 MINUTE, meta_ad_started_at = meta_ad_started_at - INTERVAL 5 MINUTE WHERE campaign_draft_ad_set_id IN (SELECT id FROM campaign_draft_ad_sets WHERE campaign_draft_id = ?)', { replacements: [c.draft] });
    meta.ageObjects(4 * 60 * 1000);
  };

  for (const mode of modes) {
    for (let at = 1; at <= TOTAL_WRITES; at++) {
      test(`${mode} at write ${at} of ${TOTAL_WRITES}: retry ends with exactly one of everything`, async () => {
        const c = await setup();
        meta.failAt(at, mode);
        await assert.rejects(() => approve(c));
        meta.clearFailure();
        await makeItLookLikeAnOldCrash(c);
        await approve(c);
        assert.deepEqual(meta.counts(), COUNTS);
        assert.equal((await h.models.CampaignDraft.findByPk(c.draft)).status, 'created');
      });
    }
  }

  test('a retry that arrives while the first attempt may still be running creates nothing', async () => {
    const c = await setup();
    meta.failAt(1, 'never-landed');
    await assert.rejects(() => approve(c));
    meta.clearFailure();
    await h.sequelize.query("UPDATE idempotency_keys SET status = 'pending', updated_at = NOW() - INTERVAL 10 MINUTE WHERE `key` LIKE ?", { replacements: [`%approve-${c.ws.org}-${c.draft}`] });
    await assert.rejects(() => approve(c), (e) => e.code === 'OPERATION_IN_PROGRESS');
    assert.equal(meta.count('campaigns'), 0);
  });

  test('two identical objects from an earlier attempt are not guessed between', async () => {
    const c = await setup();
    meta.failAt(1, 'lost-response');
    await assert.rejects(() => approve(c));
    meta.clearFailure();
    const twin = { ...meta.state.objects[0], id: 'campaigns-twin' };
    meta.state.objects.push(twin);
    await makeItLookLikeAnOldCrash(c);
    await assert.rejects(() => approve(c), (e) => e.code === 'AMBIGUOUS_EXISTING_OBJECT');
    assert.equal(meta.count('campaigns'), 2, 'nothing more was created');
  });

  test('a draft that failed because Meta refused something can be approved again and continues', async () => {
    const c = await setup();
    meta.failAt(4, 'rejected');
    await assert.rejects(() => approve(c));
    assert.equal((await h.models.CampaignDraft.findByPk(c.draft)).status, 'failed');
    meta.clearFailure();
    await approve(c);
    assert.deepEqual(meta.counts(), COUNTS);
  });
});
