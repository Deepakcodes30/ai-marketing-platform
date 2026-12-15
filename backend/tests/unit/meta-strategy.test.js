const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { chooseOptimization } = require('../../src/services/metaStrategy');
const { resolveConversionEvent } = require('../../src/services/conversionEvent');

const traffic = (o = {}) => ({ objective: 'OUTCOME_TRAFFIC', hasPixel: true, website: 'https://x.test', pageViewStatus: 'recording', goalText: 'Get qualified visitors to our pricing page', dailyBudgetPerAdSetMinor: 5000, minDailyBudgetMinor: 100, ...o });

describe('strategy engine: traffic', () => {
  test('a working Pixel, a website, enough budget and a quality goal choose landing page views', () => {
    const r = chooseOptimization(traffic());
    assert.equal(r.optimizationGoal, 'LANDING_PAGE_VIEWS'); assert.equal(r.billingEvent, 'IMPRESSIONS');
    assert.ok(r.factors.every((f) => f.ok));
  });
  for (const [name, patch, text] of [
    ['no Pixel', { hasPixel: false }, /No Meta Pixel/],
    ['no website', { website: null }, /no website/],
    ['the Pixel has never recorded a page view', { pageViewStatus: 'not_recording' }, /never recorded a page view/],
    ['the Pixel could not be checked', { pageViewStatus: 'unknown' }, /Could not confirm/],
    ['the budget is thin', { dailyBudgetPerAdSetMinor: 150 }, /too thin/],
    ['Meta\'s minimum is unknown', { minDailyBudgetMinor: null }, /unknown/],
    ['the goal is about volume', { goalText: 'Maximize clicks as cheaply as possible' }, /volume or visibility/],
    ['the goal is awareness', { goalText: 'Build brand awareness in Pune' }, /volume or visibility/],
  ]) {
    test(`stays on link clicks when ${name}, and says why`, () => {
      const r = chooseOptimization(traffic(patch));
      assert.equal(r.optimizationGoal, 'LINK_CLICKS');
      assert.match(r.reason, text);
    });
  }
  test('other objectives keep their one valid goal', () => {
    assert.equal(chooseOptimization({ objective: 'OUTCOME_AWARENESS' }).optimizationGoal, 'REACH');
    assert.equal(chooseOptimization({ objective: 'OUTCOME_LEADS' }).optimizationGoal, 'OFFSITE_CONVERSIONS');
    assert.equal(chooseOptimization({ objective: 'OUTCOME_SALES' }).optimizationGoal, 'OFFSITE_CONVERSIONS');
    assert.equal(chooseOptimization({ objective: 'OUTCOME_NONSENSE' }), null);
  });
});

describe('conversion event resolution fails closed', () => {
  const base = { objective: 'OUTCOME_LEADS', defaultEvent: 'LEAD', pixelId: 'p', accessToken: 't' };
  const checker = (fired, calls = []) => async (_p, _t, e) => { calls.push(e); if (fired === 'throw') throw new Error('boom'); return fired.includes(e); };
  test('a recommended event that fired is used', async () => {
    const r = await resolveConversionEvent({ ...base, recommended: 'SCHEDULE', check: checker(['SCHEDULE', 'LEAD']) });
    assert.deepEqual([r.eventType, r.fellBack], ['SCHEDULE', false]);
  });
  test('a recommended event that never fired falls back to LEAD only if LEAD really fired', async () => {
    const r = await resolveConversionEvent({ ...base, recommended: 'SCHEDULE', check: checker(['LEAD']) });
    assert.deepEqual([r.eventType, r.fellBack], ['LEAD', true]);
  });
  test('LEAD is verified too, not assumed', async () => {
    await assert.rejects(() => resolveConversionEvent({ ...base, recommended: 'SCHEDULE', check: checker([]) }), (e) => e.code === 'CONVERSION_EVENT_NOT_FIRING' || e.errorCode === 'CONVERSION_EVENT_NOT_FIRING' || /never fired/.test(e.message));
  });
  test('if the check itself fails, nothing proceeds', async () => {
    await assert.rejects(() => resolveConversionEvent({ ...base, recommended: 'SCHEDULE', check: checker('throw') }), (e) => e.statusCode === 503 && /Could not verify/.test(e.message));
    await assert.rejects(() => resolveConversionEvent({ ...base, recommended: null, check: checker('throw') }), (e) => e.statusCode === 503);
  });
  test('Sales must prove PURCHASE fires, with no fallback', async () => {
    const sales = { objective: 'OUTCOME_SALES', defaultEvent: 'PURCHASE', pixelId: 'p', accessToken: 't', recommended: 'LEAD' };
    const calls = [];
    await assert.rejects(() => resolveConversionEvent({ ...sales, check: checker(['LEAD'], calls) }), (e) => e.statusCode === 400);
    assert.deepEqual(calls, ['PURCHASE']);
    assert.equal((await resolveConversionEvent({ ...sales, check: checker(['PURCHASE']) })).eventType, 'PURCHASE');
  });
});

describe('conversion event check: a failed check says what Meta said', () => {
  const base = { objective: 'OUTCOME_LEADS', defaultEvent: 'LEAD', pixelId: 'p', accessToken: 't', recommended: null };
  const failing = (response) => async () => { const e = new Error('boom'); if (response) e.response = response; throw e; };
  const run = (response) => resolveConversionEvent({ ...base, check: failing(response) }).catch((e) => e);
  test('an expired login says to reconnect', async () => {
    const e = await run({ status: 400, data: { error: { code: 190, message: 'Session has expired for Priya Sharma' } } });
    assert.equal(e.statusCode, 503); assert.match(e.message, /HTTP 400, error code 190/); assert.match(e.message, /expired or was revoked/); assert.doesNotMatch(e.message, /Priya/);
  });
  test('a missing permission says which Pixel access is needed', async () => {
    const e = await run({ status: 403, data: { error: { code: 200, error_subcode: 1 } } });
    assert.match(e.message, /error code 200, subcode 1/); assert.match(e.message, /cannot read this Pixel/);
  });
  test('"invalid parameter" says to check the Pixel', async () => {
    assert.match((await run({ status: 400, data: { error: { code: 100 } } })).message, /right Pixel/);
  });
  test('no answer at all is a network problem', async () => {
    assert.match((await run(null)).message, /did not answer/);
  });
});

describe('the Pixel is asked about events by the names it records', () => {
  test('optimization enum names are translated to the Pixel\'s standard event names', () => {
    const { pixelEventName } = require('../../src/services/metaAds.service');
    assert.deepEqual(['LEAD', 'COMPLETE_REGISTRATION', 'PURCHASE', 'SUBMIT_APPLICATION', 'PageView', 'MyCustomEvent'].map(pixelEventName), ['Lead', 'CompleteRegistration', 'Purchase', 'SubmitApplication', 'PageView', 'MyCustomEvent']);
  });
});
