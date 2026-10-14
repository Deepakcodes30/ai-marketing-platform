#!/usr/bin/env node
// What do the AI features really use and cost? Read-only. Run on the server after the metering migration has been running for a while:
//   node scripts/ai-cost-report.js                 last 30 days, all businesses
//   node scripts/ai-cost-report.js --days 7 --org 12
//   node scripts/ai-cost-report.js --json          machine-readable
// Dollar figures need prices in src/config/aiRateCard.json (or the file AI_RATE_CARD_PATH names); without them you still get tokens, images, videos and counts.
require('dotenv').config();
const { buildReport } = require('../src/services/metering/aiCostReport');
const { sequelize } = require('../src/models');

const arg = (name) => { const i = process.argv.indexOf(`--${name}`); return i > -1 ? process.argv[i + 1] : undefined; };
const money = (n) => (n === null || n === undefined ? '  n/a (no price)' : `$${n.toFixed(4)}`.padStart(10));
const num = (n) => String(n).padStart(9);

(async () => {
  const days = Number(arg('days')) || 30;
  const org = arg('org') ? Number(arg('org')) : undefined;
  const report = await buildReport({ since: new Date(Date.now() - days * 864e5), organizationId: org });
  if (process.argv.includes('--json')) { console.log(JSON.stringify(report, null, 2)); return; }

  const t = report.totals;
  const pr = report.pricing; const cv = report.coverage;
  console.log(`\nCoverage: ${cv.note} (${cv.callsScanned} calls read in ${cv.pages} page(s), ${cv.durationMs} ms)`);
  console.log(`Pricing: ${pr.note}`);
  if (!pr.complete) console.log(`  not priced: ${pr.unreportedUsageCalls} call(s) with no usage reported, ${pr.noPriceCalls} with no price in force for that day${report.modelsWithoutPrices.length ? ` (${report.modelsWithoutPrices.map((m) => `${m.model}: ${m.calls}`).join(', ')})` : ''}`);
  if (pr.failedCallsWithoutUsage) console.log(`  ${pr.failedCallsWithoutUsage} failed call(s) reported no usage and are counted as $0 (providers generally do not bill failed requests - check your invoices)`);
  if (pr.unverifiedRates.length) console.log(`  rates with no source/effectiveFrom (UNVERIFIED): ${pr.unverifiedRates.join(', ')}`);
  console.log(`\nProvider usage ${report.window.since.slice(0, 10)} to ${report.window.until.slice(0, 10)}${org ? ` (business ${org})` : ''}`);
  console.log(`  calls ${t.calls} (${t.errors} failed) | input tokens ${t.inputTokens} | output tokens ${t.outputTokens} | images ${t.images} | videos ${t.videos} | speech characters ${t.characters}`);
  console.log(`  cost ${t.costUsd === null ? 'unknown - add prices to aiRateCard.json' : `$${t.costUsd.toFixed(2)}${t.costKnownForAllCalls ? '' : ' (some calls have no price yet, so this is a floor)'}`}`);
  if (report.modelsWithoutPrices.length) console.log(`  models with no price yet: ${report.modelsWithoutPrices.map((m) => `${m.model} (${m.calls} calls)`).join(', ')}`);

  const printTable = (title, rows, label) => {
    console.log(`\n${title}`);
    console.log(`${'  '.padEnd(2)}${'what'.padEnd(64)}${'calls'.padStart(8)}${'reqs'.padStart(7)}${'avg in'.padStart(9)}${'avg out'.padStart(9)}${'total cost'.padStart(12)}${'cost/request'.padStart(14)}`);
    for (const r of rows.slice(0, 40)) console.log(`  ${String(label(r)).slice(0, 62).padEnd(64)}${num(r.calls).slice(-8)}${String(r.requests).padStart(7)}${num(r.avgInputTokensPerCall)}${num(r.avgOutputTokensPerCall)}${money(r.costUsd).padStart(12)}${money(r.avgCostPerRequestUsd).padStart(14)}`);
  };
  printTable('By kind', report.byKind, (r) => r.kind);
  printTable('By feature (operation) and model', report.byOperation, (r) => r.operation);
  console.log('\nBy user action (this is what credit prices are set from)');
  console.log(`  ${'action'.padEnd(58)}${'times'.padStart(7)}${'samples'.padStart(9)}${'unpriced'.padStart(9)}${'calls/req'.padStart(11)}${'median'.padStart(11)}${'p90'.padStart(11)}${'max'.padStart(11)}  confidence`);
  for (const r of report.byAction.slice(0, 40)) console.log(`  ${r.route.slice(0, 56).padEnd(58)}${String(r.requests).padStart(7)}${String(r.sampleCount).padStart(9)}${String(r.unpricedRequests).padStart(9)}${`${r.callsPerRequestMedian}/${r.callsPerRequestMax}`.padStart(11)}${money(r.costPerRequestMedianUsd).padStart(11)}${money(r.costPerRequestP90Usd).padStart(11)}${money(r.costPerRequestMaxUsd).padStart(11)}  ${r.confidence}${r.spreadApproximate ? ' (sampled)' : ''}`);
  if (report.byCreditAction.length) {
    console.log('\nCredits against real cost (what one credit of each action really costs us - raise a price if this is too high)');
    console.log(`  ${'action'.padEnd(28)}${'credits'.padStart(8)}${'times'.padStart(7)}${'cost median'.padStart(13)}${'cost p90'.padStart(11)}${'per credit (median)'.padStart(21)}${'per credit (p90)'.padStart(18)}`);
    for (const r of report.byCreditAction) console.log(`  ${r.action.padEnd(28)}${String(r.credits ?? '?').padStart(8)}${String(r.requests).padStart(7)}${money(r.costPerRequestMedianUsd).padStart(13)}${money(r.costPerRequestP90Usd).padStart(11)}${money(r.costPerCreditMedianUsd).padStart(21)}${money(r.costPerCreditP90Usd).padStart(18)}`);
  }
  printTable('Background jobs (work the system does without anyone clicking)', report.byJob, (r) => r.job);
  console.log('\nBy business (top 15)');
  for (const o of report.byOrganization.slice(0, 15)) console.log(`  business ${String(o.organizationId).padEnd(8)} calls ${String(o.calls).padStart(7)}  cost ${money(o.costUsd)}  ${Math.round(o.systemShareOfCalls * 100)}% of its calls were background work`);
  if (report.unattributed.calls) {
    console.log(`\nNOT attributed to any business: ${report.unattributed.calls} calls (these should be fixed so they can be priced)`);
    for (const u of report.unattributed.byOperation.slice(0, 15)) console.log(`  ${u.operation}: ${u.calls}`);
  }
  console.log('');
})().catch((err) => { console.error(err.message); process.exitCode = 1; }).finally(() => sequelize.close());
