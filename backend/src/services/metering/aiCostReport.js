// Turns the recorded provider calls into the numbers credit prices are set from: what each kind of call and each user action really uses (and costs, once prices are in
// the Admin panel: AI Provider & Cost, Prices). Read-only. Money is micro-dollars internally and dollars in the output; a cost is null when it is not known - never guessed, never silently zero.
//
// SCALE: the report READS THE TABLE IN PAGES (keyset pagination on created_at, id, so it uses the time index) and folds every call into small running totals. Memory
// does not grow with the number of calls: it holds the running totals (one per operation / job / business / action), the requests currently "open" (a request is closed
// once 30 minutes of newer data have been read), and at most `maxSpreadSamples` per-request costs per action for the median / P90 (beyond that a uniform random sample
// is kept and the result is marked approximate). `maxCalls` is a hard ceiling; if it is reached the report says so (coverage.truncated) and covers only the earlier part.
//
// HONESTY: every call is priced on its own, with the rate that was in force on its day. A call that succeeded but reported no usage, or whose model has no (valid, dated)
// price, makes that call - and the request it belongs to - UNKNOWN. Unknown requests are left out of the median / P90 / max and counted separately, and the totals say
// they are a floor. `pricing.complete` is true only when nothing was unknown.
const { Op } = require('sequelize');
const { AiUsageEvent, CreditAction } = require('../../models');
const costing = require('./costing');

const UNITS = ['inputTokens', 'outputTokens', 'cachedTokens', 'images', 'videos', 'characters'];
const COLUMNS = ['id', 'createdAt', 'requestId', 'organizationId', 'source', 'job', 'route', 'actionKey', 'kind', 'operation', 'provider', 'model', 'status', 'servedModel', 'costMicros', 'costCurrency', ...UNITS];
const OPEN_WINDOW_MS = 30 * 60 * 1000;

const blank = () => ({ calls: 0, errors: 0, requests: 0, micros: 0, unknownCostCalls: 0, failedNoUsageCalls: 0, ...Object.fromEntries(UNITS.map((u) => [u, 0])) });
const usd = (micros) => (micros === null || micros === undefined ? null : Math.round(micros) / 1e6);
const round = (n) => Math.round(n * 100) / 100;

// nearest-rank percentile; the median of an even count is the mean of the two middle values
const sortNum = (a) => Float64Array.from(a).sort();
const percentile = (sorted, p) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1))] : null);
const median = (sorted) => {
  const n = sorted.length;
  if (!n) return null;
  return n % 2 ? sorted[(n - 1) / 2] : Math.round((sorted[n / 2 - 1] + sorted[n / 2]) / 2);
};

const finish = (b) => {
  const priced = b.calls - b.unknownCostCalls;
  return {
    calls: b.calls, errors: b.errors, requests: b.requests,
    callsPerRequest: round(b.calls / (b.requests || 1)),
    inputTokens: b.inputTokens, outputTokens: b.outputTokens, cachedTokens: b.cachedTokens, images: b.images, videos: b.videos, characters: b.characters,
    avgInputTokensPerCall: b.calls ? Math.round(b.inputTokens / b.calls) : 0,
    avgOutputTokensPerCall: b.calls ? Math.round(b.outputTokens / b.calls) : 0,
    costUsd: priced > 0 ? usd(b.micros) : null,
    costKnownForAllCalls: b.unknownCostCalls === 0,
    unknownCostCalls: b.unknownCostCalls,
    failedCallsWithoutUsage: b.failedNoUsageCalls,
    avgCostPerRequestUsd: priced > 0 && b.unknownCostCalls === 0 && b.requests ? usd(b.micros / b.requests) : null,
  };
};

// How far a spread can be trusted: needs enough fully-priced requests, and none that had to be left out.
const confidenceOf = (known, unpriced) => {
  if (!known) return 'none';
  if (unpriced > 0 || known < 30) return 'low';
  return known >= 200 ? 'high' : 'medium';
};

// Keeps at most `cap` values, uniformly at random (reservoir sampling), and remembers how many it saw.
const makeSpread = (cap) => ({ seen: 0, micros: [], calls: [], unpriced: 0, requests: 0, cap });
const spreadAdd = (s, calls, micros) => {
  s.requests += 1;
  s.calls.length < s.cap && s.calls.push(calls);
  if (micros === null) { s.unpriced += 1; return; }
  s.seen += 1;
  if (s.micros.length < s.cap) s.micros.push(micros);
  else { const j = Math.floor(Math.random() * s.seen); if (j < s.cap) s.micros[j] = micros; }
};
const spreadStats = (s) => {
  const m = sortNum(s.micros); const c = sortNum(s.calls);
  return {
    sampleCount: s.seen, unpricedRequests: s.unpriced, confidence: confidenceOf(s.seen, s.unpriced), spreadApproximate: s.seen > s.cap,
    callsPerRequestMedian: median(c), callsPerRequestMax: c.length ? c[c.length - 1] : null,
    costPerRequestMedianUsd: usd(median(m)), costPerRequestP90Usd: usd(percentile(m, 0.9)), costPerRequestMaxUsd: m.length ? usd(m[m.length - 1]) : null,
  };
};

// A call's dollar cost as saved when it was made; for a call with none yet, what the published prices make it.
const CURRENCY = 'USD';
const savedOrPublished = (book) => (row, at) => {
  if (row.costMicros !== null && row.costMicros !== undefined && row.costCurrency === CURRENCY) return { micros: Number(row.costMicros), state: 'priced' };
  const cost = book.costOf(row, at);
  if (cost.costState === 'charge_unknown') return { micros: 0, state: 'failed_no_usage' };
  if (cost.costState === 'unreported') return { micros: null, state: 'unreported' };
  return cost.costMicros !== null && cost.costCurrency === CURRENCY ? { micros: cost.costMicros, state: 'priced' } : { micros: null, state: 'no_price' };
};

// buildReport({ since, until, organizationId, pageSize, maxCalls, maxSpreadSamples, price, columns }) -> { window, coverage, pricing, totals, byKind, byOperation, byAction, byCreditAction, byJob, byOrganization, unattributed, modelsWithoutPrices }
// `price(row, at)` -> { micros, state } says what each call cost; the Admin panel passes one that reads the saved rupee cost (with its `columns`).
const buildReport = async ({ since, until, organizationId, pageSize = 20000, maxCalls = 10_000_000, maxSpreadSamples = 200_000, price = null, columns = [] } = {}) => {
  const book = await costing.book();
  const priceOf = price || savedOrPublished(book);
  const started = Date.now();
  const from = since || new Date(Date.now() - 30 * 864e5);
  const to = until ? new Date(until) : null;
  const baseWhere = { ...(organizationId ? { organizationId } : {}) };

  const buckets = { kind: new Map(), operation: new Map(), job: new Map(), org: new Map(), route: new Map(), unattByOp: new Map() };
  const total = blank(); const unatt = blank();
  const sysByOrg = new Map();
  const unpricedModels = new Map();
  const state = { unreported: 0, no_price: 0, failed_no_usage: 0, priced: 0 };
  const routeSpread = new Map(); const actionSpread = new Map();
  const open = new Map(); // requestId -> running request
  let scanned = 0; let pages = 0; let truncated = false; let lastSeen = null;

  const bucket = (map, key) => { let b = map.get(key); if (!b) { b = blank(); map.set(key, b); } return b; };
  const addCall = (b, row, priced, rq, bid) => {
    b.calls += 1; if (row.status === 'error') b.errors += 1;
    for (const u of UNITS) b[u] += row[u] || 0;
    if (priced.micros === null) b.unknownCostCalls += 1; else b.micros += priced.micros;
    if (priced.state === 'failed_no_usage') b.failedNoUsageCalls += 1;
    if (!rq.seen.has(bid)) { rq.seen.add(bid); b.requests += 1; }
  };
  const closeRequest = (rq) => {
    if (rq.source !== 'request') return;
    const known = !rq.unknown;
    spreadAdd(bucketSpread(routeSpread, rq.route || 'unknown route'), rq.calls, known ? rq.micros : null);
    if (rq.actionKey) spreadAdd(bucketSpread(actionSpread, rq.actionKey), rq.calls, known ? rq.micros : null);
  };
  const bucketSpread = (map, key) => { let s = map.get(key); if (!s) { s = makeSpread(maxSpreadSamples); map.set(key, s); } return s; };

  let cursor = null;
  while (!truncated) {
    const where = { ...baseWhere, createdAt: { [Op.gte]: from, ...(to ? { [Op.lt]: to } : {}) } };
    if (cursor) {
      where[Op.and] = [{ [Op.or]: [{ createdAt: { [Op.gt]: cursor.createdAt } }, { createdAt: cursor.createdAt, id: { [Op.gt]: cursor.id } }] }];
    }
    const rows = await AiUsageEvent.findAll({ where, attributes: [...COLUMNS, ...columns], order: [['createdAt', 'ASC'], ['id', 'ASC']], limit: pageSize, raw: true });
    if (!rows.length) break;
    pages += 1;
    for (const row of rows) {
      if (scanned >= maxCalls) { truncated = true; break; }
      scanned += 1;
      row.id = Number(row.id);
      const at = new Date(row.createdAt);
      lastSeen = at;
      const priced = priceOf(row, at);
      state[priced.state] += 1;
      if (priced.state === 'no_price') { const k = `${row.provider}/${row.model}`; unpricedModels.set(k, (unpricedModels.get(k) || 0) + 1); }

      const reqKey = row.requestId || `row${row.id}`;
      let rq = open.get(reqKey);
      if (!rq) { rq = { source: row.source, route: row.route, actionKey: row.actionKey || null, micros: 0, unknown: false, calls: 0, last: at, seen: new Set() }; open.set(reqKey, rq); }
      rq.calls += 1; rq.last = at;
      if (priced.micros === null) rq.unknown = true; else rq.micros += priced.micros;
      if (!rq.route && row.route) rq.route = row.route;
      if (!rq.actionKey && row.actionKey) rq.actionKey = row.actionKey;

      addCall(total, row, priced, rq, 'total');
      addCall(bucket(buckets.kind, row.kind), row, priced, rq, `k:${row.kind}`);
      const opKey = `${row.operation || 'unknown'} | ${row.provider}/${row.model}`;
      addCall(bucket(buckets.operation, opKey), row, priced, rq, `o:${opKey}`);
      if (row.source === 'request') addCall(bucket(buckets.route, row.route || 'unknown route'), row, priced, rq, `r:${row.route}`);
      if (row.source === 'system' && row.job) addCall(bucket(buckets.job, row.job), row, priced, rq, `j:${row.job}`);
      if (row.organizationId === null || row.organizationId === undefined) {
        addCall(unatt, row, priced, rq, 'unatt');
        addCall(bucket(buckets.unattByOp, `${row.operation || 'unknown'} (${row.source}${row.job ? `: ${row.job}` : ''})`), row, priced, rq, `u:${row.operation}:${row.job}`);
      } else {
        addCall(bucket(buckets.org, row.organizationId), row, priced, rq, `g:${row.organizationId}`);
        if (row.source === 'system') sysByOrg.set(row.organizationId, (sysByOrg.get(row.organizationId) || 0) + 1);
      }
    }
    // close requests that nothing newer has touched for a while (they are complete), so memory holds only the live ones
    const edge = lastSeen ? lastSeen.getTime() - OPEN_WINDOW_MS : 0;
    for (const [k, rq] of open) if (rq.last.getTime() < edge) { closeRequest(rq); open.delete(k); }
    if (rows.length < pageSize) break;
    const last = rows[rows.length - 1];
    cursor = { createdAt: last.createdAt, id: last.id };
  }
  for (const rq of open.values()) closeRequest(rq);
  open.clear();

  const table = (map, name) => [...map.entries()].map(([k, b]) => ({ [name]: k, ...finish(b) })).sort((a, b) => (b.costUsd || 0) - (a.costUsd || 0) || b.calls - a.calls);

  const byAction = table(buckets.route, 'route').map((a) => ({ ...a, ...spreadStats(routeSpread.get(a.route) || makeSpread(1)) }));
  const prices = new Map((await CreditAction.findAll()).map((a) => [a.actionKey, a.credits]));
  const byCreditAction = [...actionSpread.entries()].map(([action, s]) => {
    const st = spreadStats(s); const credits = prices.get(action) || null;
    const med = st.costPerRequestMedianUsd; const p90 = st.costPerRequestP90Usd;
    return { action, credits, requests: s.requests, sampleCount: st.sampleCount, unpricedRequests: st.unpricedRequests, confidence: st.confidence, spreadApproximate: st.spreadApproximate, costPerRequestMedianUsd: med, costPerRequestP90Usd: p90, costPerRequestMaxUsd: st.costPerRequestMaxUsd, costPerCreditMedianUsd: med !== null && credits ? med / credits : null, costPerCreditP90Usd: p90 !== null && credits ? p90 / credits : null };
  }).sort((x, y) => y.requests - x.requests);
  const orgTable = table(buckets.org, 'organizationId').map((o) => ({ ...o, systemShareOfCalls: o.calls ? round((sysByOrg.get(o.organizationId) || 0) / o.calls) : 0 }));

  const rates = book.rates.map((v) => ({ model: `${v.provider}/${v.model}`, effectiveFrom: new Date(v.effectiveFrom).toISOString().slice(0, 10), source: v.sourceRef, currency: v.currency, pricesSet: Object.keys(v.rates || {}) }));
  const unknownCalls = state.unreported + state.no_price;
  return {
    window: { since: from.toISOString(), until: (to || new Date()).toISOString() },
    currency: CURRENCY,
    coverage: { callsScanned: scanned, pages, truncated, scannedThrough: lastSeen ? lastSeen.toISOString() : null, durationMs: Date.now() - started, note: truncated ? `STOPPED at ${maxCalls} calls: everything after ${lastSeen ? lastSeen.toISOString() : 'the start'} is NOT included. Use a shorter window.` : 'The whole window was read.' },
    pricing: {
      complete: unknownCalls === 0,
      pricedCalls: state.priced, unreportedUsageCalls: state.unreported, noPriceCalls: state.no_price, failedCallsWithoutUsage: state.failed_no_usage,
      rates,
      note: unknownCalls === 0 ? 'Every call was priced from a published price.' : `${unknownCalls} call(s) could not be priced (usage not reported or no price in force), so every dollar figure here is a FLOOR, not a total.`,
    },
    totals: finish(total),
    byKind: table(buckets.kind, 'kind'),
    byOperation: table(buckets.operation, 'operation'),
    byAction,
    byCreditAction,
    byJob: table(buckets.job, 'job'),
    byOrganization: orgTable,
    unattributed: { ...finish(unatt), byOperation: table(buckets.unattByOp, 'operation') },
    modelsWithoutPrices: [...unpricedModels.entries()].map(([model, calls]) => ({ model, calls })),
  };
};

module.exports = { buildReport };
