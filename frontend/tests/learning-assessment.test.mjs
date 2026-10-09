import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const storage = new Map();
globalThis.window = { localStorage: { getItem: (k) => (storage.has(k) ? storage.get(k) : null), setItem: (k, v) => storage.set(k, String(v)), removeItem: (k) => storage.delete(k) } };

const { store } = await import('../src/store/store.js');
const { baseApi } = await import('../src/store/api/baseApi.js');
const { learningApi } = await import('../src/store/api/learningApi.js');
const { setCredentials } = await import('../src/store/slices/authSlice.js');
const { platformOutcome, overallAssessment, refreshOutcomes, unavailableSources } = await import('../src/utils/learning.js');

const ORG = 5;
const json = (data, status = 200) => new Response(JSON.stringify(status < 300 ? { success: true, data } : { success: false, error: { code: 'X', message: data } }), { status, headers: { 'content-type': 'application/json' } });
let calls; let plan; let version;
const installFetch = () => {
  calls = []; version = 1;
  globalThis.fetch = async (req) => {
    const path = new URL(req.url).pathname.replace('/api/v1', '');
    const body = req.method === 'POST' ? JSON.parse(await req.clone().text()) : null;
    calls.push({ method: req.method, path, body });
    if (path.endsWith('/learning/assess')) return plan[body.platform]();
    if (path.endsWith('/learning/scorecard')) return json({ version });
    if (path.endsWith('/learning/ledger')) return json({ learnings: [], version });
    return json({});
  };
};
const done = (items) => () => json({ assessed: items });
const fails = (msg, status = 502) => () => json(msg, status);
const assess = () => store.dispatch(learningApi.endpoints.assessCampaigns.initiate(ORG));

beforeEach(() => { store.dispatch(baseApi.util.resetApiState()); store.dispatch(setCredentials({ accessToken: 't', user: { id: 1 } })); installFetch(); });

describe('assessCampaigns keeps Google and Meta apart', () => {
  test('both succeed: two requests with the right bodies, success state, both results kept', async () => {
    plan = { google: done([{ draftId: 1, verdict: 'BETTER' }]), meta: done([{ draftId: 2, verdict: 'SIMILAR' }]) };
    const r = await assess();
    assert.equal(r.error, undefined);
    assert.equal(r.data.state, 'succeeded');
    assert.deepEqual(calls.filter((c) => c.path.endsWith('/assess')).map((c) => c.body).sort((a, b) => a.platform.localeCompare(b.platform)), [{ platform: 'google' }, { platform: 'meta' }]);
    assert.equal(r.data.outcomes.google.state, 'succeeded');
    assert.equal(r.data.outcomes.meta.state, 'succeeded');
    assert.equal(r.data.google.assessed.length, 1);
    assert.equal(r.data.meta.assessed.length, 1);
  });

  test('Google fails, Meta succeeds: partial, Meta result kept, Google error named', async () => {
    plan = { google: fails('Google Ads is not connected'), meta: done([{ draftId: 2, verdict: 'BETTER' }]) };
    const r = await assess();
    assert.equal(r.error, undefined, 'a partial result is not an error, so Meta is not thrown away');
    assert.equal(r.data.state, 'partial');
    assert.equal(r.data.outcomes.google.state, 'failed');
    assert.match(r.data.outcomes.google.message, /Google could not be assessed: Google Ads is not connected/);
    assert.equal(r.data.outcomes.meta.state, 'succeeded');
    assert.equal(r.data.meta.assessed[0].verdict, 'BETTER');
    assert.match(r.data.message, /Google/);
    assert.doesNotMatch(r.data.message, /Meta: 1 campaign assessed/, 'the message is about what went wrong');
  });

  test('Meta fails, Google succeeds: partial, Google result kept, Meta error named', async () => {
    plan = { google: done([{ draftId: 1, verdict: 'WORSE' }]), meta: fails('Meta token expired', 400) };
    const r = await assess();
    assert.equal(r.data.state, 'partial');
    assert.equal(r.data.outcomes.meta.state, 'failed');
    assert.match(r.data.outcomes.meta.message, /Meta could not be assessed: Meta token expired/);
    assert.equal(r.data.google.assessed[0].verdict, 'WORSE');
  });

  test('both fail: an error that names both, with both outcomes attached', async () => {
    plan = { google: fails('google down'), meta: fails('meta down') };
    const r = await assess();
    assert.equal(r.error.status, 'ASSESSMENT_FAILED');
    assert.equal(r.error.data.state, 'failed');
    assert.match(r.error.data.message, /google down/);
    assert.match(r.error.data.message, /meta down/);
    assert.equal(r.error.data.outcomes.google.state, 'failed');
    assert.equal(r.error.data.outcomes.meta.state, 'failed');
  });

  test('one platform has nothing to assess: that is "none", not a failure, and the other still counts', async () => {
    plan = { google: done([]), meta: done([{ draftId: 2, verdict: 'BETTER' }]) };
    const r = await assess();
    assert.equal(r.error, undefined);
    assert.equal(r.data.state, 'succeeded');
    assert.equal(r.data.outcomes.google.state, 'none');
    assert.match(r.data.outcomes.google.message, /no launched campaigns/);
  });

  test('nothing to assess anywhere', async () => {
    plan = { google: done([]), meta: done([]) };
    const r = await assess();
    assert.equal(r.data.state, 'none');
  });

  test('a 200 whose campaigns individually failed is partial, and each campaign error is kept', async () => {
    plan = { google: done([{ draftId: 1, verdict: 'BETTER' }, { draftId: 9, error: 'insights unavailable' }]), meta: done([{ draftId: 2, verdict: 'SIMILAR' }]) };
    const r = await assess();
    assert.equal(r.data.state, 'partial');
    assert.equal(r.data.outcomes.google.state, 'partial');
    assert.deepEqual(r.data.outcomes.google.errors, [{ draftId: 9, message: 'insights unavailable' }]);
    assert.match(r.data.outcomes.google.message, /1 of 2 campaigns assessed; 1 could not be \(insights unavailable\)/);
  });

  test('every campaign of a platform failing inside a 200 is a platform failure', async () => {
    plan = { google: done([{ draftId: 1, error: 'x' }]), meta: done([{ draftId: 2, error: 'y' }]) };
    const r = await assess();
    assert.equal(r.error.data.state, 'failed');
  });

  test('a campaign whose learnings record is unsettled is said to be waiting', async () => {
    plan = { google: done([{ draftId: 1, verdict: 'PENDING', provenanceUnresolved: true }]), meta: done([]) };
    const r = await assess();
    assert.match(r.data.outcomes.google.message, /waiting for the record/);
  });
});

describe('after an assessment the scorecard and ledger are fetched again', () => {
  test('both subscribed queries refetch (success and partial)', async () => {
    for (const p of [{ google: done([{ draftId: 1, verdict: 'BETTER' }]), meta: done([]) }, { google: fails('down'), meta: done([{ draftId: 2, verdict: 'BETTER' }]) }]) {
      store.dispatch(baseApi.util.resetApiState()); installFetch(); plan = p;
      const s = store.dispatch(learningApi.endpoints.getLearningScorecard.initiate(ORG));
      const l = store.dispatch(learningApi.endpoints.getLearningLedger.initiate(ORG));
      await Promise.all([s, l]);
      version = 2;
      await assess();
      await new Promise((r) => setTimeout(r, 30));
      assert.equal(learningApi.endpoints.getLearningScorecard.select(ORG)(store.getState()).data.version, 2);
      assert.equal(learningApi.endpoints.getLearningLedger.select(ORG)(store.getState()).data.version, 2);
      s.unsubscribe(); l.unsubscribe();
    }
  });

  test('both failing does not claim anything changed, but still refreshes (a platform may have partly written)', async () => {
    plan = { google: fails('a'), meta: fails('b') };
    const s = store.dispatch(learningApi.endpoints.getLearningScorecard.initiate(ORG)); await s;
    version = 3;
    await assess();
    await new Promise((r) => setTimeout(r, 30));
    // a failed mutation that returns an error still invalidates its tags in RTK Query
    assert.equal(learningApi.endpoints.getLearningScorecard.select(ORG)(store.getState()).data.version, 3);
    s.unsubscribe();
  });
});

describe('retryLearningProvenance', () => {
  test('sends the field names and types the server validates, and refreshes learning data', async () => {
    plan = {};
    const s = store.dispatch(learningApi.endpoints.getLearningScorecard.initiate(ORG)); await s;
    version = 4;
    await store.dispatch(learningApi.endpoints.retryLearningProvenance.initiate({ organizationId: ORG, targetType: 'meta_campaign_draft', targetId: 12 }));
    const call = calls.find((c) => c.path.endsWith('/learning/provenance/retry'));
    assert.equal(call.method, 'POST');
    assert.equal(call.path, `/organizations/${ORG}/learning/provenance/retry`);
    assert.deepEqual(call.body, { targetType: 'meta_campaign_draft', targetId: 12 });
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(learningApi.endpoints.getLearningScorecard.select(ORG)(store.getState()).data.version, 4);
    s.unsubscribe();
  });
});

describe('utils/learning', () => {
  test('platformOutcome of a transport failure without a message still says something useful', () => {
    assert.match(platformOutcome('google', { error: { status: 'FETCH_ERROR' } }).message, /Google could not be assessed/);
  });
  test('overallAssessment: succeeded + none stays succeeded', () => {
    assert.equal(overallAssessment({ g: { state: 'none', message: 'a' }, m: { state: 'succeeded', message: 'b' } }).state, 'succeeded');
  });
  test('refreshOutcomes understands explicit outcomes and the older text-only report', () => {
    const o = refreshOutcomes({ outcomes: { google_dna: { status: 'unavailable', note: 'db down' }, meta_dna: { status: 'success' } } });
    assert.deepEqual(o.map((x) => [x.key, x.status]), [['google_dna', 'unavailable'], ['meta_dna', 'success']]);
    const old = refreshOutcomes({ sources: { google_dna: 'ok', organic_dna: 'unavailable: nope', meta_dna: 'not enough ads' } });
    assert.deepEqual(old.map((x) => x.status), ['success', 'unavailable', 'insufficient_data']);
    assert.equal(unavailableSources({ sources: { organic_dna: 'unavailable: nope' } }).length, 1);
    assert.deepEqual(refreshOutcomes(null), []);
  });
});
