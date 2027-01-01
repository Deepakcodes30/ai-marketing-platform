// npm run pricing:check            read only: how the new versioned pricing compares with the tables billing uses
// npm run pricing:check -- --sync  first record any differences as new versions and capture missing purchase snapshots
require('dotenv').config();
const { Op } = require('sequelize');
const m = require('../src/models');
const sync = require('../src/services/pricing/sync');
const resolver = require('../src/services/pricing/resolver');

(async () => {
  console.log(`Database: ${m.sequelize.config.database} on ${m.sequelize.config.host}`);
  if (process.argv.includes('--sync')) { const r = await sync.run(); console.log(`Recorded ${r.versions} version(s) and ${r.terms} purchase snapshot(s).`); }
  const differences = await sync.differences();
  console.log(differences.length ? `${differences.length} configuration difference(s):` : 'Configuration: no differences.');
  for (const d of differences.slice(0, 50)) console.log(' ', d.kind, JSON.stringify(d.key), d.previous ? 'changed' : 'no version yet');
  const now = new Date();
  const subs = await m.BillingSubscription.findAll({ where: { status: 'active', paidThrough: { [Op.gt]: now } } });
  let missing = 0; let protectedCount = 0;
  for (const s of subs) {
    const term = await resolver.termAt(s.organizationId, now);
    if (!term) { missing += 1; continue; }
    for (const key of Object.keys(term.actionCosts || {})) {
      const p = await resolver.actionPrice(key, { organizationId: s.organizationId, at: now });
      if (p && p.source === 'term') { protectedCount += 1; console.log(`  business ${s.organizationId}: ${key} would be ${p.credits} (current ${p.currentCredits})`); }
    }
  }
  console.log(`Paid subscriptions: ${subs.length}, without a snapshot: ${missing}, protected prices: ${protectedCount}.`);
  const rows = await m.PricingShadowDiff.findAll({ attributes: ['explanation', [m.sequelize.fn('COUNT', '*'), 'n']], group: ['explanation'], raw: true });
  console.log(`Shadow log: ${rows.length ? rows.map((r) => `${r.explanation}=${r.n}`).join(', ') : 'empty'}.`);
  if (differences.length || missing) process.exitCode = 1;
})().catch((err) => { console.error(err.message); process.exitCode = 1; }).finally(() => m.sequelize.close());
