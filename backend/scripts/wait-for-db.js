// Run before migrations when a container starts. Two jobs:
//  1. WAIT: on a host that starts the app and its database at the same moment, the database often is not accepting connections yet. Retry for up to a minute
//     instead of crashing (a crash loop looks like "Application failed to respond").
//  2. EXPLAIN: sequelize-cli prints a blank "ERROR:" for some connection failures. This prints the real reason (code and message, including each address tried)
//     and which settings were used (never the password).
// Exit code 0 = database reachable, 1 = still unreachable after the retries.
const { Sequelize } = require('sequelize');
const configs = require('../src/config/database');

const env = process.env.NODE_ENV || 'development';
const cfg = configs[env];
const ATTEMPTS = Number(process.env.DB_WAIT_ATTEMPTS || 20);
const DELAY_MS = Number(process.env.DB_WAIT_DELAY_MS || 3000);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const describeError = (err) => {
  const inner = Array.isArray(err.errors) && err.errors.length ? err.errors : [err.original || err];
  return inner.map((e) => (e.message && e.code && e.message.includes(e.code) ? e.message : [e.code, e.message].filter(Boolean).join(' '))).filter(Boolean).join(' | ') || String(err);
};

(async () => {
  if (!cfg) { console.error(`[db] no database configuration for NODE_ENV="${env}"`); process.exit(1); }
  const ssl = cfg.dialectOptions && cfg.dialectOptions.ssl ? 'on (verified)' : 'off';
  console.log(`[db] connecting: host=${cfg.host || '(not set)'} port=${cfg.port || '(default 3306)'} database=${cfg.database || '(not set)'} user=${cfg.username || '(not set)'} password=${cfg.password ? 'set' : 'NOT SET'} tls=${ssl}`);
  if (!cfg.host) console.error('[db] DB_HOST is not set, so the app would look for a database on this same container and find none.');
  for (let attempt = 1; attempt <= ATTEMPTS; attempt += 1) {
    const sequelize = new Sequelize(cfg.database, cfg.username, cfg.password || null, { ...cfg, logging: false, retry: { max: 0 }, pool: { max: 1, acquire: 10000 } });
    try {
      await sequelize.authenticate();
      await sequelize.close();
      console.log(`[db] reachable (attempt ${attempt}).`);
      process.exit(0);
    } catch (err) {
      console.error(`[db] attempt ${attempt}/${ATTEMPTS} failed: ${describeError(err)}`);
      await sequelize.close().catch(() => {});
      if (attempt < ATTEMPTS) await sleep(DELAY_MS);
    }
  }
  console.error('[db] giving up: the database could not be reached. Check DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, DB_NAME, that the database service is running, and DB_SSL (false for a private-network database).');
  process.exit(1);
})();
