const crypto = require('crypto');

// Lazily resolved so requiring this file never forces a DB connection,
// and so tests can inject their own connection.
const defaultDb = () => require('../models').sequelize;

// Every query here passes logging:false: they run on each rate-limited
// request (so they'd flood the logs), and the keys contain user ids and IP
// addresses that have no business ending up in log files.
const SWEEP_INTERVAL_MS = 10 * 60 * 1000;
const FALLBACK_LOG_INTERVAL_MS = 30 * 1000;
const FALLBACK_MAX_ENTRIES = 10000;
const MAX_KEY_LENGTH = 200;

// One shared sweeper for every limiter's store: expired windows are
// equivalent to no row at all, so deleting them is always safe, and
// several app instances each running it just means a harmless no-op
// delete most of the time.
let sweeperStarted = false;
const startSweeper = (db) => {
  if (sweeperStarted) return;
  sweeperStarted = true;
  setInterval(async () => {
    try {
      await db.query('DELETE FROM rate_limits WHERE reset_at < UTC_TIMESTAMP(3) LIMIT 5000', { logging: false });
    } catch (err) {
      console.error('[rateLimit] sweep of expired windows failed:', err.message);
    }
  }, SWEEP_INTERVAL_MS).unref();
};

// A single atomic statement: either creates the window, resets an
// expired one, or increments the live one. MySQL evaluates the SET
// assignments left to right, so `hits` is decided from the OLD reset_at
// before reset_at itself is rewritten - the order below matters.
const INCREMENT_SQL = `
  INSERT INTO rate_limits (\`key\`, hits, reset_at)
  VALUES (:key, 1, DATE_ADD(UTC_TIMESTAMP(3), INTERVAL :windowMicros MICROSECOND))
  ON DUPLICATE KEY UPDATE
    hits = IF(reset_at <= UTC_TIMESTAMP(3), 1, hits + 1),
    reset_at = IF(reset_at <= UTC_TIMESTAMP(3), DATE_ADD(UTC_TIMESTAMP(3), INTERVAL :windowMicros MICROSECOND), reset_at)
`;

// Reads the row this connection just wrote. Time remaining is computed
// by the database (TIMESTAMPDIFF against its own clock) so no timezone
// or app-clock assumptions leak in.
const READ_SQL = `
  SELECT hits, TIMESTAMPDIFF(MICROSECOND, UTC_TIMESTAMP(3), reset_at) AS remaining
  FROM rate_limits WHERE \`key\` = :key
`;

class MySqlRateLimitStore {
  // prefix: unique per limiter, so limiters with different windows and
  // ceilings never share a counter. db: injectable for tests.
  constructor({ prefix, db } = {}) {
    if (!prefix) throw new Error('MySqlRateLimitStore needs a unique prefix per limiter.');
    this.prefix = prefix;
    this.db = db || null;
    this.localKeys = false; // counters are shared, not per-process
    this.fallback = new Map();
    this.lastFallbackLogAt = 0;
    this.windowMs = 60 * 1000;
  }

  init(options) {
    this.windowMs = options.windowMs;
    startSweeper(this._db());
  }

  _db() {
    if (!this.db) this.db = defaultDb();
    return this.db;
  }

  _key(clientKey) {
    const full = `${this.prefix}:${clientKey}`;
    // Keep well inside the column size; hash rather than truncate so two
    // long keys can never collide by sharing a prefix.
    if (full.length <= MAX_KEY_LENGTH) return full;
    return `${this.prefix}:h:${crypto.createHash('sha256').update(clientKey).digest('hex')}`;
  }

  async increment(clientKey) {
    const key = this._key(clientKey);
    try {
      const db = this._db();
      return await db.transaction({ logging: false }, async (transaction) => {
        await db.query(INCREMENT_SQL, { replacements: { key, windowMicros: this.windowMs * 1000 }, transaction, logging: false });
        // Same transaction, so our own row lock is still held: nobody can
        // change it between the write above and this read, making the
        // count we return exact rather than "roughly right under load".
        const [rows] = await db.query(READ_SQL, { replacements: { key }, transaction, logging: false });
        const row = rows[0];
        return {
          totalHits: Number(row.hits),
          resetTime: new Date(Date.now() + Math.max(Number(row.remaining) / 1000, 0)),
        };
      });
    } catch (err) {
      this._logFallback(err);
      return this._fallbackIncrement(key);
    }
  }

  async get(clientKey) {
    const key = this._key(clientKey);
    try {
      const [rows] = await this._db().query(READ_SQL, { replacements: { key }, logging: false });
      const row = rows[0];
      if (!row || Number(row.remaining) <= 0) return undefined;
      return { totalHits: Number(row.hits), resetTime: new Date(Date.now() + Number(row.remaining) / 1000) };
    } catch (err) {
      this._logFallback(err);
      const entry = this.fallback.get(key);
      return entry && entry.resetTime > new Date() ? { totalHits: entry.hits, resetTime: entry.resetTime } : undefined;
    }
  }

  async decrement(clientKey) {
    const key = this._key(clientKey);
    try {
      await this._db().query('UPDATE rate_limits SET hits = GREATEST(hits, 1) - 1 WHERE `key` = :key', { replacements: { key }, logging: false });
    } catch (err) {
      this._logFallback(err);
      const entry = this.fallback.get(key);
      if (entry && entry.hits > 0) entry.hits -= 1;
    }
  }

  async resetKey(clientKey) {
    const key = this._key(clientKey);
    this.fallback.delete(key);
    try {
      await this._db().query('DELETE FROM rate_limits WHERE `key` = :key', { replacements: { key }, logging: false });
    } catch (err) {
      this._logFallback(err);
    }
  }

  async resetAll() {
    this.fallback.clear();
    try {
      // Escape LIKE wildcards in the prefix so one limiter's reset can
      // never touch another's rows.
      const like = `${this.prefix.replace(/[\\%_]/g, '\\$&')}:%`;
      await this._db().query('DELETE FROM rate_limits WHERE `key` LIKE :like', { replacements: { like }, logging: false });
    } catch (err) {
      this._logFallback(err);
    }
  }

  // ---- degraded mode ----
  // If the database is unreachable or the table is missing (e.g. the
  // migration wasn't run), rate limiting must not silently vanish - and
  // must not take the endpoint down with it. Falling back to per-process
  // counters keeps a real, if weaker, limit in force, and the error is
  // logged (throttled) so it's never a silent downgrade.
  _fallbackIncrement(key) {
    const now = new Date();
    if (this.fallback.size > FALLBACK_MAX_ENTRIES) {
      for (const [k, v] of this.fallback) if (v.resetTime <= now) this.fallback.delete(k);
    }
    const existing = this.fallback.get(key);
    if (!existing || existing.resetTime <= now) {
      const fresh = { hits: 1, resetTime: new Date(now.getTime() + this.windowMs) };
      this.fallback.set(key, fresh);
      return { totalHits: fresh.hits, resetTime: fresh.resetTime };
    }
    existing.hits += 1;
    return { totalHits: existing.hits, resetTime: existing.resetTime };
  }

  _logFallback(err) {
    const now = Date.now();
    if (now - this.lastFallbackLogAt < FALLBACK_LOG_INTERVAL_MS) return;
    this.lastFallbackLogAt = now;
    console.error(`[rateLimit] "${this.prefix}" MySQL store unavailable, using per-process counters until it recovers: ${err.message}`);
  }
}

module.exports = MySqlRateLimitStore;
