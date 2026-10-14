// Phase 8: cost mathematics, honest unknowns, rate history, and the paged report. (Database integration tests.)
const h = require('../helpers/db');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { test, describe, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const env = require('../../src/config/env');
const { AiUsageEvent } = require('../../src/models');
const rateCard = require('../../src/services/metering/rateCard');
const { buildReport } = require('../../src/services/metering/aiCostReport');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ratecard-'));
const writeRates = (models) => { const f = path.join(tmp, `r${Math.random().toString(36).slice(2)}.json`); fs.writeFileSync(f, JSON.stringify({ currency: 'USD', models })); env.metering.rateCardPath = f; rateCard.reset(); };
before(() => {});
after(async () => { env.metering.rateCardPath = null; rateCard.reset(); await h.sequelize.close(); });
beforeEach(async () => { await AiUsageEvent.destroy({ where: {} }); writeRates({}); });

describe('exact arithmetic', () => {
  const U = { provider: 'p', model: 'm' };
  test('large volumes and fractional prices do not drift (integer arithmetic, half-up rounding)', () => {
    writeRates({ 'p/m': { inputPerMTok: 0.075, outputPerMTok: 0.3, perImage: 0.0391, perMillionCharacters: 4 } });
    // 123,456,789,012 input tokens x $0.075 per million = $9,259.259175900 -> 9,259,259,176 micro-dollars (rounded half up)
    assert.equal(rateCard.costMicros({ ...U, inputTokens: 123_456_789_012 }), 9_259_259_176);
    assert.equal(rateCard.costMicros({ ...U, outputTokens: 1 }), 0, 'a fraction of a micro-dollar rounds to 0');
    assert.equal(rateCard.costMicros({ ...U, outputTokens: 2 }), 1, '0.6 micro-dollars rounds up');
    assert.equal(rateCard.costMicros({ ...U, images: 3 }), 117_300); // 3 x $0.0391
    assert.equal(rateCard.costMicros({ ...U, characters: 7 }), 28);
  });
  test('a price with more than 9 decimals, a negative or a non-number is an invalid rate: cost unknown, not wrong', () => {
    writeRates({ 'p/m': { inputPerMTok: 0.0000000001, outputPerMTok: -1, perImage: '0.04' } });
    assert.equal(rateCard.costMicros({ ...U, inputTokens: 10 }), null);
    assert.equal(rateCard.costMicros({ ...U, outputTokens: 10 }), null);
    assert.equal(rateCard.costMicros({ ...U, images: 1 }), null);
  });
  test('cached tokens cannot exceed the input total and are priced at the cached rate when there is one', () => {
    writeRates({ 'p/m': { inputPerMTok: 3, cachedInputPerMTok: 0.3 } });
    assert.equal(rateCard.costMicros({ ...U, inputTokens: 1000, cachedTokens: 5000 }), 300, 'cached is clamped to the 1000 actually fed in');
  });
  test('an image billed by tokens is not charged a second time as an image; with no token usage reported, the per-image price applies', () => {
    writeRates({ 'p/img': { outputPerMTok: 30, perImage: 0.039 } });
    const I = { provider: 'p', model: 'img', kind: 'image' };
    assert.equal(rateCard.costMicros({ ...I, outputTokens: 1290, images: 1 }), 38_700);
    assert.equal(rateCard.costMicros({ ...I, images: 1 }), 39_000);
    writeRates({ 'p/img': { outputPerMTok: 30, perImage: 0.039, imageBilling: 'per_image' } });
    assert.equal(rateCard.costMicros({ ...I, outputTokens: 1290, images: 1 }), 38_700 + 39_000, 'explicitly per-image billing adds both units if both were used');
  });
});

describe('unknown is not zero', () => {
  const T = { provider: 'p', model: 'm', kind: 'text', status: 'ok' };
  test('a successful call that reported no usage is unknown; a failed call with none is counted as 0 and disclosed; a priced call is exact', () => {
    writeRates({ 'p/m': { inputPerMTok: 1, outputPerMTok: 2 } });
    assert.deepEqual(rateCard.priceCall({ ...T, inputTokens: null, outputTokens: null }), { micros: null, state: 'unreported' });
    assert.deepEqual(rateCard.priceCall({ ...T, status: 'error', inputTokens: null, outputTokens: null }), { micros: 0, state: 'failed_no_usage' });
    assert.deepEqual(rateCard.priceCall({ ...T, inputTokens: 0, outputTokens: 0 }), { micros: 0, state: 'priced' }, 'a real, reported zero is zero');
    assert.deepEqual(rateCard.priceCall({ ...T, inputTokens: 1000, outputTokens: 500 }), { micros: 2000, state: 'priced' });
    assert.deepEqual(rateCard.priceCall({ ...T, kind: 'video', videos: null }), { micros: null, state: 'unreported' });
    assert.deepEqual(rateCard.priceCall({ ...T, provider: 'x', inputTokens: 5 }), { micros: null, state: 'no_price' });
  });
  test('a failed call that DID report usage (the provider billed it) is priced', () => {
    writeRates({ 'p/m': { inputPerMTok: 1, outputPerMTok: 2 } });
    assert.equal(rateCard.priceCall({ ...T, status: 'error', inputTokens: 1000, outputTokens: 0 }).micros, 1000);
  });
});

describe('rates change over time', () => {
  test('each call is priced with the rate in force on its own day; before the first dated rate the cost is unknown', () => {
    writeRates({ 'p/m': { versions: [
      { effectiveFrom: '2026-01-01', source: 'https://example.test/prices (checked 2026-01-02)', inputPerMTok: 1 },
      { effectiveFrom: '2026-07-01', source: 'invoice 123', inputPerMTok: 2 },
    ] } });
    const c = { provider: 'p', model: 'm', kind: 'text', status: 'ok', inputTokens: 1_000_000, outputTokens: null };
    assert.equal(rateCard.priceCall(c, new Date('2025-12-31T23:00:00Z')).state, 'no_price');
    assert.equal(rateCard.priceCall(c, new Date('2026-03-01T00:00:00Z')).micros, 1_000_000);
    assert.equal(rateCard.priceCall(c, new Date('2026-07-01T00:00:00Z')).micros, 2_000_000);
    assert.deepEqual(rateCard.describe().map((r) => [r.effectiveFrom, r.verified]), [['2026-01-01', true], ['2026-07-01', true]]);
    writeRates({ 'p/m': { inputPerMTok: 1 } });
    assert.equal(rateCard.describe()[0].verified, false, 'a price with no source or date is flagged as unverified');
  });
  test('the report applies the dated rate to the day of each call', async () => {
    writeRates({ 'p/m': { versions: [{ effectiveFrom: '2026-01-01', source: 's', inputPerMTok: 1 }, { effectiveFrom: '2026-07-01', source: 's', inputPerMTok: 2 }] } });
    const ev = (at, id) => AiUsageEvent.create({ organizationId: 1, source: 'request', route: 'POST /x', requestId: id, kind: 'text', operation: 'o', provider: 'p', model: 'm', status: 'ok', inputTokens: 1_000_000, outputTokens: 0, createdAt: at });
    await ev(new Date('2026-06-30T10:00:00Z'), 'old'); await ev(new Date('2026-07-02T10:00:00Z'), 'new');
    const rep = await buildReport({ since: new Date('2026-01-01') });
    assert.equal(rep.totals.costUsd, 3); // $1 + $2, not $4 and not $2
  });
});

describe('the report never presents a floor as a total', () => {
  const ev = (over) => AiUsageEvent.create({ organizationId: 1, userId: 1, source: 'request', route: 'POST /organizations/:organizationId/hooks', requestId: `r${Math.random()}`, kind: 'text', operation: 'op', provider: 'p', model: 'm', status: 'ok', inputTokens: 1000, outputTokens: 500, ...over });
  test('calls without usage and models without prices are counted, named, and make pricing "incomplete"', async () => {
    writeRates({ 'p/m': { inputPerMTok: 1, outputPerMTok: 2 } });
    for (let i = 0; i < 3; i++) await ev({ requestId: `ok${i}` });
    await ev({ requestId: 'nouse', inputTokens: null, outputTokens: null });
    await ev({ requestId: 'noprice', provider: 'q', model: 'zz' });
    await ev({ requestId: 'failed', status: 'error', inputTokens: null, outputTokens: null });
    const rep = await buildReport({ since: new Date(Date.now() - 864e5) });
    assert.equal(rep.pricing.complete, false);
    assert.equal(rep.pricing.unreportedUsageCalls, 1); assert.equal(rep.pricing.noPriceCalls, 1); assert.equal(rep.pricing.failedCallsWithoutUsage, 1); assert.equal(rep.pricing.pricedCalls, 3);
    assert.match(rep.pricing.note, /FLOOR/);
    assert.equal(rep.totals.costKnownForAllCalls, false); assert.equal(rep.totals.unknownCostCalls, 2);
    const a = rep.byAction[0];
    assert.equal(a.requests, 6); assert.equal(a.sampleCount, 4, '3 priced + the failed one counted as 0'); assert.equal(a.unpricedRequests, 2);
    assert.equal(a.confidence, 'low');
    assert.deepEqual(rep.modelsWithoutPrices, [{ model: 'q/zz', calls: 1 }]);
  });
  test('stats are computed over the fully priced requests only, with the unpriced ones counted beside them', async () => {
    writeRates({ 'p/m': { inputPerMTok: 1, outputPerMTok: 2 } });
    for (const n of [1000, 2000, 3000, 4000]) await ev({ requestId: `p${n}`, inputTokens: n, outputTokens: 0 });
    await ev({ requestId: 'u', provider: 'q', model: 'zz' });
    const a = (await buildReport({ since: new Date(Date.now() - 864e5) })).byAction[0];
    assert.equal(a.costPerRequestMedianUsd, 0.0025); // mean of the two middle values 2000 and 3000 micro-dollars
    assert.equal(a.costPerRequestP90Usd, 0.004); // nearest rank: ceil(0.9 x 4) = 4th value
    assert.equal(a.costPerRequestMaxUsd, 0.004);
    assert.equal(a.unpricedRequests, 1);
  });
  test('confidence rises with the number of fully priced requests', async () => {
    writeRates({ 'p/m': { inputPerMTok: 1, outputPerMTok: 2 } });
    await AiUsageEvent.bulkCreate(Array.from({ length: 200 }, (_, i) => ({ organizationId: 1, source: 'request', route: 'POST /big', requestId: `b${i}`, kind: 'text', operation: 'o', provider: 'p', model: 'm', status: 'ok', inputTokens: 10, outputTokens: 10 })));
    await AiUsageEvent.bulkCreate(Array.from({ length: 30 }, (_, i) => ({ organizationId: 1, source: 'request', route: 'POST /mid', requestId: `m${i}`, kind: 'text', operation: 'o', provider: 'p', model: 'm', status: 'ok', inputTokens: 10, outputTokens: 10 })));
    const rep = await buildReport({ since: new Date(Date.now() - 864e5) });
    assert.equal(rep.byAction.find((x) => x.route === 'POST /big').confidence, 'high');
    assert.equal(rep.byAction.find((x) => x.route === 'POST /mid').confidence, 'medium');
  });
});

describe('paging, memory and truncation', () => {
  const ev = (i, over = {}) => ({ organizationId: (i % 3) + 1, source: 'request', route: `POST /r${i % 4}`, requestId: `q${Math.floor(i / 2)}`, kind: 'text', operation: `op${i % 5}`, provider: 'p', model: 'm', status: i % 11 === 0 ? 'error' : 'ok', inputTokens: 100 + i, outputTokens: 10, ...over });
  test('reading in tiny pages gives exactly the same report as one big read (requests that straddle a page boundary are not split)', async () => {
    writeRates({ 'p/m': { inputPerMTok: 1, outputPerMTok: 2 } });
    await AiUsageEvent.bulkCreate(Array.from({ length: 101 }, (_, i) => ev(i)));
    const a = await buildReport({ since: new Date(Date.now() - 864e5), pageSize: 100000 });
    const b = await buildReport({ since: new Date(Date.now() - 864e5), pageSize: 3 });
    const strip = (r) => JSON.parse(JSON.stringify({ ...r, coverage: undefined, window: undefined }));
    assert.deepEqual(strip(b), strip(a));
    assert.ok(b.coverage.pages > 30); assert.equal(a.coverage.callsScanned, 101); assert.equal(b.coverage.truncated, false);
  });
  test('a hard ceiling stops the read, SAYS so, and shows how far it got', async () => {
    writeRates({ 'p/m': { inputPerMTok: 1, outputPerMTok: 2 } });
    await AiUsageEvent.bulkCreate(Array.from({ length: 50 }, (_, i) => ev(i)));
    const r = await buildReport({ since: new Date(Date.now() - 864e5), maxCalls: 20, pageSize: 7 });
    assert.equal(r.coverage.truncated, true); assert.equal(r.coverage.callsScanned, 20); assert.equal(r.totals.calls, 20);
    assert.match(r.coverage.note, /NOT included/);
  });
  test('past the sample cap the spread is a uniform sample and is marked approximate; counts stay exact', async () => {
    writeRates({ 'p/m': { inputPerMTok: 1, outputPerMTok: 2 } });
    await AiUsageEvent.bulkCreate(Array.from({ length: 60 }, (_, i) => ({ ...ev(i), route: 'POST /one', requestId: `s${i}`, status: 'ok', inputTokens: 1000, outputTokens: 0 })));
    const a = (await buildReport({ since: new Date(Date.now() - 864e5), maxSpreadSamples: 10 })).byAction[0];
    assert.equal(a.requests, 60); assert.equal(a.sampleCount, 60); assert.equal(a.spreadApproximate, true); assert.equal(a.costPerRequestMedianUsd, 0.001);
  });
});
