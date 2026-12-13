// Re-encrypts every stored provider token with the CURRENT key (ENCRYPTION_KEY), after a key change.  Dry run unless --apply.
//
//   node scripts/rotate-encryption-key.js            report only: how many values are on which key, and which could not be read
//   node scripts/rotate-encryption-key.js --apply    re-encrypt them (each value is checked to read back before it is written; safe to run again)
//
// Before running: put the NEW key in ENCRYPTION_KEY and the OLD one in ENCRYPTION_PREVIOUS_KEYS and deploy. Only when this reports "done" can the old key be removed. See DEPLOY.md.
const { rotate } = require('../src/services/encryptionRotation.service');
const { sequelize } = require('../src/models');
const enc = require('../src/utils/tokenEncryption.util');

const num = (n, d) => { const i = process.argv.indexOf(n); return i > -1 ? Number(process.argv[i + 1]) || d : d; };
(async () => {
  try {
    enc.assertKeyRing();
    const apply = process.argv.includes('--apply');
    const r = await rotate({ apply, batch: num('--batch', 200) });
    console.log(JSON.stringify({ event: 'encryption_rotation', currentKeyId: r.currentKeyId, previousKeys: enc.previousKeyCount(), applied: apply, totals: r.totals, valuesPerKey: r.byKey, columns: r.columns }));
    r.failures.slice(0, 50).forEach((f) => console.error(`Cannot read ${f.table}.${f.column} row ${f.id} (${f.key}): ${f.reason}`));
    if (r.failures.length > 50) console.error(`...and ${r.failures.length - 50} more.`);
    if (!apply) console.log(r.done ? 'Dry run: everything is already on the current key.' : 'Dry run: nothing was changed. Add --apply to re-encrypt the values counted as "wouldRewrite".');
    else if (r.done) console.log('Done: every stored value is on the current key. The old key(s) can now be removed from ENCRYPTION_PREVIOUS_KEYS.');
    else console.log('NOT done: some values could not be read or changed while running. Keep ENCRYPTION_PREVIOUS_KEYS, fix the rows listed above, and run this again.');
    if (r.totals.unreadable > 0 || (apply && !r.done)) process.exitCode = 1;
  } catch (err) { console.error(err.message); process.exitCode = 1; } finally { await sequelize.close(); }
})();
