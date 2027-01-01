require('./utils/httpErrorLog.util');
require('./utils/fonts.util').ensureBundledFonts(); // before anything draws text: slides and video frames use the bundled fonts
const app = require('./app');
const env = require('./config/env');
const { sequelize } = require('./models');
const { startAllSchedulers } = require('./services/schedulers');
const { shutdown: shutdownSchedulers } = require('./services/schedulerRunner.service');
const { describeSandbox } = require('./services/mediaSandbox.service');
const { assertEmailReady, describeEmail } = require('./services/email.service');
const schemaStatus = require('./services/schemaStatus.service');
const tokenEncryption = require('./utils/tokenEncryption.util');
const encryptionRotation = require('./services/encryptionRotation.service');

const start = async () => {
  try {
    if (env.encryptionKey || env.encryptionPreviousKeys) tokenEncryption.assertKeyRing(); // a malformed key or old-key list should stop the server now, not fail one connected account at a time
    assertEmailReady(); // a server that could not send a verification or reset email should not start (and never prints links in production)
    await sequelize.authenticate();
    console.log('Database connection established.');

    // A database that is behind the code makes whole pages fail ("Try again"), so say so now and stop, unless told to carry on (ALLOW_PENDING_MIGRATIONS=true).
    const schema = await schemaStatus.check({ force: true });
    const behind = schemaStatus.describe(schema);
    if (behind) {
      console.error(`\n[database] ${behind}\n[database] Pending: ${schema.pending.map((f) => f.replace(/\.js$/, '')).join(', ')}\n`);
      if (process.env.ALLOW_PENDING_MIGRATIONS !== 'true') {
        console.error('[database] Not starting. (Set ALLOW_PENDING_MIGRATIONS=true to start anyway; pages that need the new tables or columns will report an error.)');
        process.exit(1);
      }
    }

    // The one silent way to break every connected account: ENCRYPTION_KEY changed without keeping the old key. Say so loudly (sampling only; nothing is changed).
    encryptionRotation.probe().then((p) => { if (p.unreadable.length) console.error(`\n[encryption] ${p.unreadable.length} stored token(s) cannot be decrypted with the keys configured (${p.unreadable.slice(0, 3).map((u) => `${u.table}.${u.column}#${u.id}`).join(', ')}...). If ENCRYPTION_KEY was changed, put the OLD key in ENCRYPTION_PREVIOUS_KEYS. See DEPLOY.md.\n`); }).catch(() => {});

    app.listen(env.port, () => {
      console.log(`Server running on port ${env.port} [${env.nodeEnv}]`);
      console.log(describeSandbox());
      console.log(describeEmail());
      console.log(`Google Ads API: ${env.google.adsApiVersion}${env.google.adsDeveloperToken ? ' (developer-token header configured - optional since 2026-09-09)' : ''}`);
    });

    require('./services/referencePhotos.service').start(); // on every web server: the photos may be on this one's disk

    // Background jobs run here unless a dedicated worker does (RUN_SCHEDULERS=false). Either way each job is guarded by a database lease, so running them in
    // several processes at once is safe - they take turns rather than duplicating the work.
    if (env.runSchedulers) {
      startAllSchedulers();
      require('./services/staleGeneration.service').startStaleRecovery();
      require('./services/pricing/sync').start();
    }
    else console.log('Background jobs are disabled in this process (RUN_SCHEDULERS=false); a worker process must run them.');
  } catch (err) {
    console.error('Unable to start server:', err);
    process.exit(1);
  }
};

const stop = async (signal) => {
  console.log(`${signal} received - letting running background jobs finish, then exiting`);
  await shutdownSchedulers();
  process.exit(0);
};
process.on('SIGTERM', () => stop('SIGTERM'));
process.on('SIGINT', () => stop('SIGINT'));

start();
