#!/usr/bin/env node
// Confirms Meta and Google accept the requests this platform sends, using a TEST account. Read backend/scripts/LIVE_SANDBOX.md first.
//
//   node scripts/live-sandbox-check.js --platform meta   --org 1 --user 1 --ad-account 7 --page 3 --image-url https://.../picture.png            (dry run: reads only)
//   node scripts/live-sandbox-check.js --platform meta   ... --go                                                                                 (creates one PAUSED campaign, checks it, deletes it)
//   node scripts/live-sandbox-check.js --platform meta --register --org 1 --user 1 --sandbox-account act_123 [--from-ad-account 1] [--go]  (one-time: save a sandbox account Meta did not list)
//   node scripts/live-sandbox-check.js --platform google --org 1 --user 1 --ad-account 4 --final-url https://your-site.example/ [--go]
//
// Nothing runs unless LIVE_SANDBOX_CONFIRM, and the account's id in LIVE_SANDBOX_META_ACCOUNT_IDS / LIVE_SANDBOX_GOOGLE_CUSTOMER_IDS, are set (see the runbook).
require('dotenv').config();
const live = require('./lib/liveSandbox');

const parse = (argv) => {
  const out = { go: false };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--go') out.go = true;
    else if (a === '--register') out.register = true;
    else if (a === '--assume-page-eligible') out.assumePageEligible = true;
    else if (a.startsWith('--')) { out[a.slice(2).replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = argv[i + 1]; i += 1; }
  }
  return out;
};

const usage = (why) => {
  console.error(`${why}\n\nUsage:\n  node scripts/live-sandbox-check.js --platform meta --org <id> --user <ownerId> --ad-account <id> --page <socialAccountId> --image-url <public https image> [--budget 5] [--go]\n  node scripts/live-sandbox-check.js --platform google --org <id> --user <ownerId> --ad-account <id> --final-url <https page> [--budget 5] [--go]\n\nWithout --go it only reads. See backend/scripts/LIVE_SANDBOX.md.`);
  process.exit(2);
};

(async () => {
  if (process.argv.includes('--version')) { console.log(`live-sandbox-check ${live.VERSION}`); process.exit(0); }
  const a = parse(process.argv.slice(2));
  const num = (k) => (a[k] !== undefined && /^\d+$/.test(a[k]) ? Number(a[k]) : null);
  if (!['meta', 'google'].includes(a.platform)) usage('Choose --platform meta or --platform google.');
  const orgId = num('org'); const userId = num('user'); const adAccountId = num('adAccount');
  if (a.register) {
    if (a.platform !== 'meta') usage('--register is only for Meta.');
    if (!orgId || !userId || !/^(act_)?\d+$/.test(a.sandboxAccount || '')) usage('--register needs --org, --user and --sandbox-account act_<number>.');
    const rr = await live.registerMetaSandbox({ orgId, userId, sandboxAccountId: a.sandboxAccount, fromAdAccountId: num('fromAdAccount'), token: process.env.LIVE_SANDBOX_META_TOKEN || null, go: a.go });
    console.log(`\nRegister Meta sandbox account (${a.go ? 'WITH --go' : 'dry run'})\n${live.format(rr)}\n`);
    console.log(rr.ok() ? (a.go ? 'RESULT: done.' : 'RESULT: dry run OK. Run again with --go to save it.') : 'RESULT: FAIL - see the FAIL lines above.');
    try { await require('../src/models').sequelize.close(); } catch { /* nothing to close */ }
    process.exit(rr.ok() ? 0 : 1);
  }
  if (!orgId || !userId || !adAccountId) usage('--org, --user (the workspace owner) and --ad-account (the platform\'s id for the ad account, not Meta\'s act_ id) are required numbers.');
  const budget = a.budget === undefined ? 5 : Number(a.budget);
  if (!(budget > 0 && budget <= 5000)) usage('--budget must be between 0 and 5000 (a daily amount in the account currency; Meta has a minimum that depends on the currency, e.g. far more than 5 in INR). It is a test account and nothing is delivered.');

  let report;
  if (a.platform === 'meta') {
    const pageId = num('page');
    if (!pageId) usage('--page (the id of the connected Facebook Page in this platform) is required for Meta.');
    if (!/^https:\/\/\S+$/.test(a.imageUrl || '')) usage('--image-url must be a public https image URL (Meta fetches it).');
    report = await live.runMeta({ orgId, userId, adAccountId, pageId, imageUrl: a.imageUrl, budget, go: a.go, assumePageEligible: !!a.assumePageEligible });
  } else {
    if (!/^https:\/\/\S+$/.test(a.finalUrl || '')) usage('--final-url must be an https page address.');
    report = await live.runGoogle({ orgId, userId, adAccountId, finalUrl: a.finalUrl, budget, go: a.go });
  }

  console.log(`\nLive ${a.platform} check (${a.go ? 'WITH --go' : 'dry run'})\n${live.format(report)}\n`);
  console.log(report.ok() ? (a.go ? 'RESULT: PASS - the platform\'s requests were accepted, everything was paused, and it was cleaned up.' : 'RESULT: dry run OK. Run again with --go to create and remove one paused test campaign.') : 'RESULT: FAIL - see the FAIL lines above.');
  try { await require('../src/models').sequelize.close(); } catch { /* nothing to close */ }
  process.exit(report.ok() ? 0 : 1);
})().catch((err) => { console.error('The check itself crashed:', err.message); process.exit(1); });
