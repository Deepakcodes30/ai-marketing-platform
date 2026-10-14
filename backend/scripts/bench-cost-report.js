#!/usr/bin/env node
// Benchmark for the AI cost report on a large synthetic table. DESTRUCTIVE to ai_usage_events, so it only runs against a database whose name contains "test".
//   TEST_DB_NAME=ai_marketing_test node -r ./tests/helpers/env.js scripts/bench-cost-report.js --rows 1000000
require('../tests/helpers/env');
const { sequelize, AiUsageEvent } = require('../src/models');
const rateCard = require('../src/services/metering/rateCard');
const { buildReport } = require('../src/services/metering/aiCostReport');
const env = require('../src/config/env');

const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > -1 ? Number(process.argv[i + 1]) : d; };
const ROWS = arg('rows', 1_000_000);
const mb = (b) => Math.round(b / 1048576);

(async () => {
  if (!/test/.test(process.env.DB_NAME || '')) throw new Error('refusing to run: DB_NAME must contain "test"');
  const fs = require('fs'); const os = require('os'); const path = require('path');
  const f = path.join(os.tmpdir(), `bench-rates-${process.pid}.json`);
  fs.writeFileSync(f, JSON.stringify({ currency: 'USD', models: { 'anthropic/m': { versions: [{ effectiveFrom: '2026-01-01', source: 'bench', inputPerMTok: 3, outputPerMTok: 15 }] } } }));
  env.metering.rateCardPath = f; rateCard.reset();

  await AiUsageEvent.destroy({ where: {}, truncate: true });
  const t0 = Date.now();
  // ~2.5 calls per request; 40 routes; 200 businesses; spread over 30 days
  await sequelize.query(`
    INSERT INTO ai_usage_events (organization_id, user_id, source, job, route, request_id, kind, operation, provider, model, status, input_tokens, output_tokens, cached_tokens, images, videos, characters, action_key, duration_ms, created_at)
    SELECT 1 + (n % 200), 1, IF(n % 10 = 0, 'system', 'request'), IF(n % 10 = 0, 'learning.refresh', NULL), CONCAT('POST /organizations/:organizationId/r', n % 40), CONCAT('req', FLOOR(n / 2.5)),
           'text', CONCAT('op', n % 25), 'anthropic', 'm', IF(n % 50 = 0, 'error', 'ok'), 500 + (n % 3000), 100 + (n % 900), NULL, NULL, NULL, NULL, CONCAT('act', n % 40), 800,
           DATE_SUB(NOW(), INTERVAL (n % 30) DAY) - INTERVAL (n % 86400) SECOND
    FROM (SELECT a.i + b.i * 1000 + c.i * 1000000 AS n FROM
            (SELECT 0 i UNION SELECT 1 UNION SELECT 2 UNION SELECT 3 UNION SELECT 4 UNION SELECT 5 UNION SELECT 6 UNION SELECT 7 UNION SELECT 8 UNION SELECT 9) c,
            (SELECT t.i*100 + u.i*10 + v.i AS i FROM (SELECT 0 i UNION SELECT 1 UNION SELECT 2 UNION SELECT 3 UNION SELECT 4 UNION SELECT 5 UNION SELECT 6 UNION SELECT 7 UNION SELECT 8 UNION SELECT 9) t,
                   (SELECT 0 i UNION SELECT 1 UNION SELECT 2 UNION SELECT 3 UNION SELECT 4 UNION SELECT 5 UNION SELECT 6 UNION SELECT 7 UNION SELECT 8 UNION SELECT 9) u,
                   (SELECT 0 i UNION SELECT 1 UNION SELECT 2 UNION SELECT 3 UNION SELECT 4 UNION SELECT 5 UNION SELECT 6 UNION SELECT 7 UNION SELECT 8 UNION SELECT 9) v) a,
            (SELECT t.i*100 + u.i*10 + v.i AS i FROM (SELECT 0 i UNION SELECT 1 UNION SELECT 2 UNION SELECT 3 UNION SELECT 4 UNION SELECT 5 UNION SELECT 6 UNION SELECT 7 UNION SELECT 8 UNION SELECT 9) t,
                   (SELECT 0 i UNION SELECT 1 UNION SELECT 2 UNION SELECT 3 UNION SELECT 4 UNION SELECT 5 UNION SELECT 6 UNION SELECT 7 UNION SELECT 8 UNION SELECT 9) u,
                   (SELECT 0 i UNION SELECT 1 UNION SELECT 2 UNION SELECT 3 UNION SELECT 4 UNION SELECT 5 UNION SELECT 6 UNION SELECT 7 UNION SELECT 8 UNION SELECT 9) v) b
          ) s WHERE n < ${ROWS}`);
  const [[{ c }]] = await sequelize.query('SELECT COUNT(*) c FROM ai_usage_events');
  console.log(`seeded ${c} rows in ${Date.now() - t0} ms`);

  let peak = 0; const tick = setInterval(() => { peak = Math.max(peak, process.memoryUsage().heapUsed); }, 25);
  global.gc && global.gc();
  const base = process.memoryUsage().heapUsed;
  const t1 = Date.now();
  const rep = await buildReport({ since: new Date(Date.now() - 31 * 864e5) });
  const ms = Date.now() - t1;
  clearInterval(tick);
  console.log(JSON.stringify({ rows: Number(c), seconds: Math.round(ms / 100) / 10, callsScanned: rep.coverage.callsScanned, pages: rep.coverage.pages, truncated: rep.coverage.truncated, peakHeapMB: mb(peak), baseHeapMB: mb(base), actions: rep.byAction.length, orgs: rep.byOrganization.length, pricingComplete: rep.pricing.complete }));

  // for comparison: what the previous design held in memory (one row per request x model x operation, for the whole window)
  const t2 = Date.now(); let before = process.memoryUsage().heapUsed;
  const old = await AiUsageEvent.findAll({ attributes: ['requestId', 'organizationId', 'source', 'job', 'route', 'actionKey', 'kind', 'operation', 'provider', 'model', [sequelize.fn('COUNT', sequelize.col('id')), 'calls']], group: ['requestId', 'organizationId', 'source', 'job', 'route', 'actionKey', 'kind', 'operation', 'provider', 'model'], raw: true });
  global.gc && global.gc();
  console.log(JSON.stringify({ previousDesign: { rowsHeldInMemory: old.length, seconds: Math.round((Date.now() - t2) / 100) / 10, heapGrowthMB: mb(process.memoryUsage().heapUsed - before) } }));
  console.log(JSON.stringify(await sequelize.query('EXPLAIN SELECT id FROM ai_usage_events WHERE created_at >= (NOW() - INTERVAL 31 DAY) ORDER BY created_at, id LIMIT 20000', { type: sequelize.QueryTypes.SELECT })));
})().catch((e) => { console.error(e.message); process.exitCode = 1; }).finally(() => sequelize.close());
