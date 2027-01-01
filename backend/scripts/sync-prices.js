// npm run prices              show what differs between src/config/creditPrices.json and the database (writes nothing)
// npm run prices -- --apply   write those differences to the database
require('dotenv').config();
const file = require('../src/config/creditPrices.json');
const { sequelize } = require('../src/models');
const sync = require('../src/services/priceSync.service');

(async () => {
  const applying = process.argv.includes('--apply');
  const { changes, errors, notInFile, managed } = await (applying ? sync.apply(file) : sync.compare(file));
  if (errors.length) { console.error(`Nothing was changed. Fix these first:\n- ${errors.join('\n- ')}`); process.exitCode = 1; return; }
  console.log(`Database: ${sequelize.config.database} on ${sequelize.config.host}`);
  if (!changes.length) console.log('The database already matches the file.');
  for (const c of changes) console.log(`${c.table.padEnd(7)} ${c.key.padEnd(30)} ${c.field.padEnd(15)} ${c.from ?? '-'} -> ${c.to}`);
  if (managed.length) console.log(`Managed in the Admin panel (Subscription & Pricing), left as they are: ${managed.join(', ')}`);
  if (notInFile.length) console.log(`Not in the file, left as they are: ${notInFile.join(', ')}`);
  if (changes.length) console.log(applying ? `Applied ${changes.length} change(s).` : 'Preview only. Run again with --apply to write them.');
})().catch((err) => { console.error(err.message); process.exitCode = 1; }).finally(() => sequelize.close());
