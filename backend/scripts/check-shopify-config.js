// Is shopify/shopify.app.toml ready to deploy for this server?   node scripts/check-shopify-config.js [path-to-toml]      (exit 1 if anything must be fixed)
// Run it with the server's own settings (APP_URL, CLIENT_URL, SHOPIFY_CLIENT_ID), e.g. on Railway, or locally with those set. Reads one file; changes nothing; calls nothing.
require('dotenv').config();
const fs = require('fs'); const path = require('path');
const env = require('../src/config/env');
const { check } = require('../src/services/shopifyConfigCheck.service');

const file = process.argv[2] || path.join(__dirname, '../../shopify/shopify.app.toml');
let text;
try { text = fs.readFileSync(file, 'utf8'); } catch { console.error(`Cannot read ${file}`); process.exit(1); }
const findings = check(text, { appUrl: env.appUrl, clientUrl: env.clientUrl, clientId: (env.stores && env.stores.shopify && env.stores.shopify.clientId) || process.env.SHOPIFY_CLIENT_ID || '', production: env.nodeEnv === 'production' });
const mark = { ok: 'ok  ', warn: 'WARN', fail: 'FAIL' };
findings.forEach((x) => console.log(`${mark[x.level]} ${x.message}`));
const bad = findings.filter((x) => x.level === 'fail').length;
console.log(bad ? `\n${bad} thing(s) to fix before \`shopify app deploy\`.` : '\nThe file matches this server. Next: run `shopify app deploy`, then send a test of each privacy webhook from the Dev Dashboard.');
process.exit(bad ? 1 : 0);
