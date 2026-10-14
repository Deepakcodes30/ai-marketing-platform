// Deletes old AI usage measurements (ai_usage_events). Dry run unless --apply.   node scripts/purge-ai-usage.js --days 180 [--apply]
const { purge } = require('../src/services/metering/aiRetention');
const { sequelize } = require('../src/models');

const arg = (n) => { const i = process.argv.indexOf(n); return i > -1 ? process.argv[i + 1] : undefined; };
(async () => {
  try {
    const days = Number(arg('--days'));
    const r = await purge({ days, apply: process.argv.includes('--apply') });
    console.log(JSON.stringify({ event: 'ai_usage_purge', ...r, cutoff: r.cutoff.toISOString() }));
    if (!r.applied) console.log('Dry run: nothing was deleted. Add --apply to delete the rows counted above.');
  } catch (err) { console.error(err.message); process.exitCode = 1; } finally { await sequelize.close(); }
})();
