const h = require('../helpers/db');
const { test, describe, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const models = require('../../src/models');
const googleCreative = require('../../src/services/googleCreativeIntelligence.service');
const metaCreative = require('../../src/services/creativeDna.service');
const googleIntel = require('../../src/services/googleIntelligence.service');
const businessBrain = require('../../src/services/businessBrain.service');
const organicDna = require('../../src/services/contentDna/analyze');
const learning = require('../../src/services/learning.service');

after(() => h.sequelize.close());

// Every outside read the refresh makes is replaced, one at a time, by something that works or throws; the database is real.
const saved = {};
const stub = (obj, key, fn) => { saved[`${obj === models.GoogleAdAccount ? 'acct' : key}:${key}`] = [obj, key, obj[key]]; obj[key] = fn; };
const enough = async () => ({ sufficientData: true, attributes: {} });
const organicObservation = { platform: 'instagram', source: 'organic_dna', dimension: 'hook_style', value: 'question', kind: 'WORKED', claim: 'Posts that open with a question get more engagement', scope: {}, evidence: { strength: 'strong' } };
const healthy = (accounts = []) => {
  stub(googleCreative, 'computeAttributeStats', enough);
  stub(metaCreative, 'computeAttributeStats', enough);
  stub(googleIntel, 'getCreativeIntelligence', async () => ({ patterns: [] }));
  stub(googleIntel, 'loadAnalysisInput', async () => ({ terms: [] }));
  stub(businessBrain, 'buildContext', async () => ({}));
  stub(organicDna, 'analyseOrg', async () => ({ sufficientData: true, observations: [organicObservation] }));
  stub(models.GoogleAdAccount, 'unscoped', () => ({ findAll: async () => accounts }));
};
afterEach(() => { for (const [obj, key, orig] of Object.values(saved)) obj[key] = orig; for (const k of Object.keys(saved)) delete saved[k]; });

let ws;
beforeEach(async () => { ws = await h.makeWorkspace(); });
const refresh = () => learning.refreshLedger(ws.org, ws.owner.id);
const status = (r, k) => r.outcomes[k].status;
const organicRows = async () => (await h.sequelize.query('SELECT status FROM marketing_learnings WHERE organization_id = ? AND source = ?', { replacements: [ws.org, 'organic_dna'] }))[0];
const staleLearning = (source, platform) => h.row('marketing_learnings', { organization_id: ws.org, platform, source, status: 'supported', kind: 'WORKED', dimension: 'd', value: 'v', dedupe_key: `${source}`.padEnd(40, 'x'), claim: `old ${source}`, first_observed_at: new Date(Date.now() - 400 * 864e5), last_observed_at: new Date(Date.now() - 400 * 864e5) });
const statusOf = async (id) => (await h.sequelize.query('SELECT status s FROM marketing_learnings WHERE id = ?', { replacements: [id] }))[0][0].s;

describe('every source of the learning refresh stands alone', () => {
  test('everything healthy: each source reports success or insufficient data, and the plain-text sources agree', async () => {
    healthy();
    const r = await refresh();
    assert.deepEqual(Object.keys(r.outcomes).sort(), ['google_asset_pattern', 'google_dna', 'google_search_word', 'meta_dna', 'organic_dna']);
    assert.equal(status(r, 'google_dna'), 'success');
    assert.equal(status(r, 'meta_dna'), 'success');
    assert.equal(status(r, 'organic_dna'), 'success');
    assert.equal(status(r, 'google_asset_pattern'), 'insufficient_data');
    assert.equal(r.sources.google_dna, 'ok');
    assert.equal(r.created, 1);
  });

  test('Google account discovery fails (database): both account-based Google sources are unavailable; Google DNA, Meta and organic still refresh', async () => {
    healthy();
    stub(models.GoogleAdAccount, 'unscoped', () => ({ findAll: async () => { throw new Error('ER_LOCK_DEADLOCK'); } }));
    const r = await refresh();
    assert.equal(status(r, 'google_asset_pattern'), 'unavailable');
    assert.equal(status(r, 'google_search_word'), 'unavailable');
    assert.match(r.outcomes.google_asset_pattern.note, /connected Google accounts could not be read \(ER_LOCK_DEADLOCK\)/);
    assert.equal(status(r, 'google_dna'), 'success');
    assert.equal(status(r, 'meta_dna'), 'success');
    assert.equal(status(r, 'organic_dna'), 'success');
    assert.equal((await organicRows()).length, 1, 'organic learning was written despite the Google failure');
    assert.match(r.sources.google_asset_pattern, /^unavailable: /, 'older readers still see the text form');
  });

  test('business context fails to load: only the search-word source is unavailable, and it says why', async () => {
    healthy([{ id: 1 }]);
    stub(businessBrain, 'buildContext', async () => { throw new Error('brain offline'); });
    const r = await refresh();
    assert.equal(status(r, 'google_search_word'), 'unavailable');
    assert.match(r.outcomes.google_search_word.note, /business context could not be read \(brain offline\)/);
    assert.equal(status(r, 'google_asset_pattern'), 'insufficient_data', 'it does not need the context');
    assert.equal(status(r, 'meta_dna'), 'success');
    assert.equal(status(r, 'organic_dna'), 'success');
  });

  test('a Google API failure on one source leaves the other Google sources and everything else alone', async () => {
    healthy([{ id: 1 }]);
    stub(googleIntel, 'getCreativeIntelligence', async () => { throw new Error('Google Ads API: quota exceeded'); });
    const r = await refresh();
    assert.equal(status(r, 'google_asset_pattern'), 'unavailable');
    assert.match(r.outcomes.google_asset_pattern.note, /quota exceeded/);
    assert.equal(status(r, 'google_search_word'), 'insufficient_data');
    assert.equal(status(r, 'google_dna'), 'success');
    assert.equal(status(r, 'meta_dna'), 'success');
    assert.equal(status(r, 'organic_dna'), 'success');
  });

  test('Google DNA failing does not stop Meta or organic', async () => {
    healthy();
    stub(googleCreative, 'computeAttributeStats', async () => { throw new Error('google dna down'); });
    const r = await refresh();
    assert.equal(status(r, 'google_dna'), 'unavailable');
    assert.equal(status(r, 'meta_dna'), 'success');
    assert.equal(status(r, 'organic_dna'), 'success');
    assert.equal(r.created, 1);
  });

  test('Meta failing does not stop Google or organic', async () => {
    healthy();
    stub(metaCreative, 'computeAttributeStats', async () => { throw new Error('meta insights down'); });
    const r = await refresh();
    assert.equal(status(r, 'meta_dna'), 'unavailable');
    assert.equal(status(r, 'google_dna'), 'success');
    assert.equal(status(r, 'organic_dna'), 'success');
    assert.equal((await organicRows()).length, 1);
  });

  test('organic analysis failing does not stop Google or Meta', async () => {
    healthy();
    stub(organicDna, 'analyseOrg', async () => { throw new Error('post_performance unreadable'); });
    const r = await refresh();
    assert.equal(status(r, 'organic_dna'), 'unavailable');
    assert.equal(status(r, 'google_dna'), 'success');
    assert.equal(status(r, 'meta_dna'), 'success');
    assert.equal((await organicRows()).length, 0);
  });

  test('every source failing at once: no throw, five unavailable outcomes, no learning invented', async () => {
    healthy([{ id: 1 }]);
    const boom = (m) => async () => { throw new Error(m); };
    stub(models.GoogleAdAccount, 'unscoped', () => ({ findAll: boom('accounts') }));
    stub(googleCreative, 'computeAttributeStats', boom('g'));
    stub(metaCreative, 'computeAttributeStats', boom('m'));
    stub(organicDna, 'analyseOrg', boom('o'));
    const r = await refresh();
    assert.deepEqual(Object.values(r.outcomes).map((o) => o.status), ['unavailable', 'unavailable', 'unavailable', 'unavailable', 'unavailable']);
    assert.equal(r.created, 0);
    assert.equal(r.total, 0);
  });
});

describe('an unavailable source is not evidence that its learnings went stale', () => {
  test('a learning from a source that could not be read keeps its standing; the same learning from a source that WAS read and showed nothing is retired', async () => {
    healthy();
    const fromMeta = await staleLearning('meta_dna', 'meta');
    const fromGoogle = await staleLearning('google_dna', 'google');
    const fromOrganic = await staleLearning('organic_dna', 'instagram');
    stub(metaCreative, 'computeAttributeStats', async () => { throw new Error('meta down'); }); // unreadable
    stub(organicDna, 'analyseOrg', async () => ({ sufficientData: false, observations: [], reason: 'not enough measured posts yet' })); // readable, nothing to say
    const r = await refresh();
    assert.equal(status(r, 'meta_dna'), 'unavailable');
    assert.equal(await statusOf(fromMeta), 'supported', 'unavailable -> left exactly as it was');
    assert.equal(await statusOf(fromOrganic), 'retired', 'read, but nothing re-observed in over a year -> stale');
    assert.equal(await statusOf(fromGoogle), 'retired');
  });

  test('when everything is unavailable no learning is retired, contradicted or changed', async () => {
    healthy();
    const ids = [await staleLearning('meta_dna', 'meta'), await staleLearning('google_dna', 'google'), await staleLearning('organic_dna', 'instagram')];
    const boom = async () => { throw new Error('down'); };
    stub(googleCreative, 'computeAttributeStats', boom); stub(metaCreative, 'computeAttributeStats', boom); stub(organicDna, 'analyseOrg', boom);
    await refresh();
    for (const id of ids) assert.equal(await statusOf(id), 'supported');
  });

  test('a source that is unavailable one day and readable the next is back to normal', async () => {
    healthy();
    stub(organicDna, 'analyseOrg', async () => { throw new Error('flaky'); });
    assert.equal(status(await refresh(), 'organic_dna'), 'unavailable');
    stub(organicDna, 'analyseOrg', async () => ({ sufficientData: true, observations: [organicObservation] }));
    const r = await refresh();
    assert.equal(status(r, 'organic_dna'), 'success');
    assert.equal((await organicRows()).length, 1);
  });
});

describe('who may refresh', () => {
  test('a viewer cannot; a stranger cannot', async () => {
    healthy();
    const viewer = await ws.withRole('viewer');
    await assert.rejects(() => learning.refreshLedger(ws.org, viewer.id), (e) => e.statusCode === 403 || e.status === 403);
    const stranger = await h.makeUser();
    await assert.rejects(() => learning.refreshLedger(ws.org, stranger.id), (e) => [403, 404].includes(e.statusCode || e.status));
  });
});
