// Turns the recorded provider calls into the numbers credit prices are set from: what each kind of call and each user action really uses (and costs, once prices are in
// config/aiRateCard.json). Read-only. Money is micro-dollars internally and dollars in the output; a cost is null when a price needed for it is missing - never guessed.
const { Op } = require('sequelize');
const { AiUsageEvent, CreditAction } = require('../../models');
const rateCard = require('./rateCard');

const UNITS = ['inputTokens', 'outputTokens', 'cachedTokens', 'images', 'videos', 'characters'];
const add = (a, b) => { for (const u of UNITS) a[u] += b[u] || 0; };
const blank = () => ({ calls: 0, errors: 0, requests: new Set(), micros: 0, unknownCostCalls: 0, ...Object.fromEntries(UNITS.map((u) => [u, 0])) });
const usd = (micros) => (micros === null ? null : Math.round(micros) / 1e6);

const sum = (bucket, row) => {
  bucket.calls += row.calls;
  bucket.errors += row.errorCalls;
  bucket.requests.add(row.requestId || `row${row.key}`);
  add(bucket, row);
  if (row.micros === null) bucket.unknownCostCalls += row.calls; else bucket.micros += row.micros;
};
const finish = (bucket) => {
  const requests = bucket.requests.size || 1;
  const priced = bucket.calls - bucket.unknownCostCalls;
  return {
    calls: bucket.calls, errors: bucket.errors, requests: bucket.requests.size,
    callsPerRequest: round(bucket.calls / requests),
    inputTokens: bucket.inputTokens, outputTokens: bucket.outputTokens, cachedTokens: bucket.cachedTokens, images: bucket.images, videos: bucket.videos, characters: bucket.characters,
    avgInputTokensPerCall: bucket.calls ? Math.round(bucket.inputTokens / bucket.calls) : 0,
    avgOutputTokensPerCall: bucket.calls ? Math.round(bucket.outputTokens / bucket.calls) : 0,
    costUsd: priced > 0 ? usd(bucket.micros) : null,
    costKnownForAllCalls: bucket.unknownCostCalls === 0,
    avgCostPerRequestUsd: priced > 0 && bucket.unknownCostCalls === 0 ? usd(bucket.micros / requests) : null,
  };
};
const round = (n) => Math.round(n * 100) / 100;
const percentile = (sorted, p) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] : null);

// buildReport({ since, until, organizationId }) -> { window, totals, byOperation, byAction, byJob, byOrganization, unattributed, modelsWithoutPrices }
const buildReport = async ({ since, until, organizationId } = {}) => {
  const from = since || new Date(Date.now() - 30 * 864e5);
  const where = { createdAt: { [Op.gte]: from, ...(until ? { [Op.lt]: until } : {}) }, ...(organizationId ? { organizationId } : {}) };
  // one row per request x model x operation: small enough to aggregate here, granular enough to answer every question below
  const rows = (await AiUsageEvent.findAll({
    where,
    attributes: [
      'requestId', 'organizationId', 'source', 'job', 'route', 'actionKey', 'kind', 'operation', 'provider', 'model',
      [AiUsageEvent.sequelize.fn('COUNT', AiUsageEvent.sequelize.col('id')), 'calls'],
      [AiUsageEvent.sequelize.literal("SUM(status = 'error')"), 'errorCalls'],
      ...['input_tokens', 'output_tokens', 'cached_tokens', 'images', 'videos', 'characters'].map((c) => [AiUsageEvent.sequelize.fn('COALESCE', AiUsageEvent.sequelize.fn('SUM', AiUsageEvent.sequelize.col(c)), 0), c]),
    ],
    group: ['requestId', 'organizationId', 'source', 'job', 'route', 'actionKey', 'kind', 'operation', 'provider', 'model'],
    raw: true,
  })).map((r, key) => {
    const row = {
      key, requestId: r.requestId, organizationId: r.organizationId, source: r.source, job: r.job, route: r.route, actionKey: r.actionKey || null, kind: r.kind, operation: r.operation, provider: r.provider, model: r.model,
      calls: Number(r.calls), errorCalls: Number(r.errorCalls),
      inputTokens: Number(r.input_tokens), outputTokens: Number(r.output_tokens), cachedTokens: Number(r.cached_tokens), images: Number(r.images), videos: Number(r.videos), characters: Number(r.characters),
    };
    row.micros = rateCard.costMicros(row);
    return row;
  });

  const groupBy = (keyOf) => {
    const m = new Map();
    for (const r of rows) { const k = keyOf(r); if (k === null) continue; if (!m.has(k)) m.set(k, blank()); sum(m.get(k), r); }
    return m;
  };
  const table = (m, name) => [...m.entries()].map(([k, b]) => ({ [name]: k, ...finish(b) })).sort((a, b) => (b.costUsd || 0) - (a.costUsd || 0) || b.calls - a.calls);

  const total = blank(); rows.forEach((r) => sum(total, r));

  // a user action = one request: its cost is the sum over every call it made, so the spread (typical vs worst case) can be read, not just an average
  const perRequest = new Map();
  for (const r of rows) {
    if (r.source !== 'request') continue;
    const k = r.requestId;
    if (!perRequest.has(k)) perRequest.set(k, { route: r.route, actionKey: r.actionKey || null, micros: 0, unknown: false, calls: 0 });
    const p = perRequest.get(k);
    p.calls += r.calls;
    if (r.micros === null) p.unknown = true; else p.micros += r.micros;
  }
  const spread = new Map();
  for (const p of perRequest.values()) {
    if (!spread.has(p.route)) spread.set(p.route, { micros: [], calls: [], unknown: false });
    const s = spread.get(p.route);
    s.calls.push(p.calls);
    if (p.unknown) s.unknown = true; else s.micros.push(p.micros);
  }
  const byAction = table(groupBy((r) => (r.source === 'request' ? (r.route || 'unknown route') : null)), 'route').map((a) => {
    const s = spread.get(a.route) || { micros: [], calls: [], unknown: true };
    const sorted = [...s.micros].sort((x, y) => x - y);
    const calls = [...s.calls].sort((x, y) => x - y);
    return { ...a, callsPerRequestMedian: percentile(calls, 0.5), callsPerRequestMax: calls.length ? calls[calls.length - 1] : null, costPerRequestMedianUsd: !s.unknown && sorted.length ? usd(percentile(sorted, 0.5)) : null, costPerRequestP90Usd: !s.unknown && sorted.length ? usd(percentile(sorted, 0.9)) : null, costPerRequestMaxUsd: !s.unknown && sorted.length ? usd(sorted[sorted.length - 1]) : null };
  });

  // Credits against real cost, per priced action: what one credit of this action really costs us. A price is right when cost per credit is comfortably below what a credit sells for.
  const prices = new Map((await CreditAction.findAll()).map((a) => [a.actionKey, a.credits]));
  const perAction = new Map();
  for (const p of perRequest.values()) {
    if (!p.actionKey) continue;
    if (!perAction.has(p.actionKey)) perAction.set(p.actionKey, { micros: [], unknown: false, requests: 0 });
    const a = perAction.get(p.actionKey);
    a.requests += 1;
    if (p.unknown) a.unknown = true; else a.micros.push(p.micros);
  }
  const byCreditAction = [...perAction.entries()].map(([action, a]) => {
    const sorted = [...a.micros].sort((x, y) => x - y);
    const credits = prices.get(action) || null;
    const med = !a.unknown && sorted.length ? usd(percentile(sorted, 0.5)) : null;
    const p90 = !a.unknown && sorted.length ? usd(percentile(sorted, 0.9)) : null;
    return { action, credits, requests: a.requests, costPerRequestMedianUsd: med, costPerRequestP90Usd: p90, costPerCreditMedianUsd: med !== null && credits ? med / credits : null, costPerCreditP90Usd: p90 !== null && credits ? p90 / credits : null };
  }).sort((x, y) => y.requests - x.requests);

  const byOrg = groupBy((r) => (r.organizationId === null ? null : r.organizationId));
  const orgTable = table(byOrg, 'organizationId').map((o) => {
    const mine = rows.filter((r) => r.organizationId === o.organizationId);
    const sys = blank(); mine.filter((r) => r.source === 'system').forEach((r) => sum(sys, r));
    return { ...o, systemShareOfCalls: o.calls ? round(sys.calls / o.calls) : 0 };
  });

  const unattributedRows = rows.filter((r) => r.organizationId === null);
  const unatt = blank(); unattributedRows.forEach((r) => sum(unatt, r));
  const unattByOp = new Map();
  for (const r of unattributedRows) { const k = `${r.operation || 'unknown'} (${r.source}${r.job ? `: ${r.job}` : ''})`; if (!unattByOp.has(k)) unattByOp.set(k, blank()); sum(unattByOp.get(k), r); }

  const unpriced = new Map();
  for (const r of rows) if (r.micros === null) unpriced.set(`${r.provider}/${r.model}`, (unpriced.get(`${r.provider}/${r.model}`) || 0) + r.calls);

  return {
    window: { since: from.toISOString(), until: (until ? new Date(until) : new Date()).toISOString() },
    currency: rateCard.load().currency || 'USD',
    totals: finish(total),
    byKind: table(groupBy((r) => r.kind), 'kind'),
    byOperation: table(groupBy((r) => `${r.operation || 'unknown'} | ${r.provider}/${r.model}`), 'operation'),
    byAction: byAction,
    byCreditAction,
    byJob: table(groupBy((r) => (r.source === 'system' && r.job ? r.job : null)), 'job'),
    byOrganization: orgTable,
    unattributed: { ...finish(unatt), byOperation: table(unattByOp, 'operation') },
    modelsWithoutPrices: [...unpriced.entries()].map(([model, calls]) => ({ model: model, calls })),
  };
};

module.exports = { buildReport };
