// npm run db:links   add the foreign keys that could not be added during the migration because some rows named something that no longer exists
require('dotenv').config();
const links = require('../src/services/tableLinks.service');
const { sequelize } = require('../src/models');

links.add().then(({ added, skipped }) => {
  console.log(added.length ? `Added: ${added.join(', ')}` : 'Nothing to add.');
  for (const s of skipped) console.log(`Not added: ${s.name}, because ${s.strays} row(s) name something that no longer exists.`);
  if (skipped.length) process.exitCode = 1;
}).catch((err) => { console.error(err.message); process.exitCode = 1; }).finally(() => sequelize.close());
