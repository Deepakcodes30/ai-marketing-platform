#!/usr/bin/env node
// Operator tool for AI_DEBUG_CAPTURE. Run on the server:
//   npm run ai-debug -- list              recent captures (no content)
//   npm run ai-debug -- show <requestId>  print the decrypted raw response(s) for one request id (taken from the log line)
//   npm run ai-debug -- purge             delete everything that has expired
// What `show` prints can contain customer and business data: do not paste it into tickets or chats.
require('dotenv').config();
const svc = require('../src/services/aiDebugCapture.service');
const { sequelize } = require('../src/models');

(async () => {
  const [cmd, arg] = process.argv.slice(2);
  if (cmd === 'list') {
    for (const r of await svc.list()) console.log(`${r.id}\t${r.requestId}\t${r.operation}\t${r.kind}\t${r.responseChars} chars\texpires ${r.expiresAt.toISOString()}`);
  } else if (cmd === 'show' && arg) {
    const rows = await svc.read(arg);
    if (!rows.length) console.log('Nothing stored for that request id (never captured, or already expired).');
    for (const r of rows) {
      console.log(`--- ${r.operation} | ${r.provider}/${r.model} | ${r.kind} | ${r.responseChars} chars${r.truncated ? ' (truncated)' : ''} | expires ${r.expiresAt.toISOString()}`);
      console.log(r.raw);
    }
  } else if (cmd === 'purge') {
    console.log(`Deleted ${await svc.purgeExpired()} expired capture(s).`);
  } else {
    console.log('Usage: npm run ai-debug -- list | show <requestId> | purge');
    process.exitCode = 1;
  }
  await sequelize.close();
})().catch((err) => { console.error('ai-debug failed:', err.message); process.exit(1); });
