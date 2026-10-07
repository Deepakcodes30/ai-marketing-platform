// Distributed leases on the database already in use (as the rate limiter does) - no extra infrastructure. Every time comparison uses the DATABASE's clock, never the app servers',
// so instances whose clocks disagree cannot both believe they hold a lease.
const { sequelize } = require('../models');

const q = (sql, replacements) => sequelize.query(sql, { replacements, logging: false });
const affected = (res) => Number((res[1] && res[1].affectedRows) ?? (res[0] && res[0].affectedRows) ?? 0);

// Takes the lease only if nobody holds it (or the holder's lease expired) AND the job did not finish within the last `minGapMs`.
// Returns { token } on success, or null. Atomic: when several instances race, exactly one wins.
const acquire = async (name, holder, { ttlMs, minGapMs = 0 }) => {
  try {
    await q(
      `INSERT INTO scheduler_leases (name, holder, token, expires_at, last_started_at, runs, created_at, updated_at)
       VALUES (:name, :holder, 1, DATE_ADD(NOW(3), INTERVAL :ttl MICROSECOND), NOW(3), 1, NOW(), NOW())`,
      { name, holder, ttl: ttlMs * 1000 }
    );
    return { token: 1 };
  } catch (err) {
    if (!/Duplicate entry|ER_DUP_ENTRY/i.test(`${err.message} ${err.parent?.code || ''}`)) throw err;
  }
  const res = await q(
    `UPDATE scheduler_leases
        SET holder = :holder, token = token + 1, expires_at = DATE_ADD(NOW(3), INTERVAL :ttl MICROSECOND), last_started_at = NOW(3), runs = runs + 1, updated_at = NOW()
      WHERE name = :name
        AND expires_at < NOW(3)
        AND (last_finished_at IS NULL OR last_finished_at < DATE_SUB(NOW(3), INTERVAL :gap MICROSECOND))`,
    { name, holder, ttl: ttlMs * 1000, gap: minGapMs * 1000 }
  );
  if (affected(res) !== 1) return null;
  const [rows] = await q('SELECT token FROM scheduler_leases WHERE name = :name AND holder = :holder', { name, holder });
  return rows[0] ? { token: Number(rows[0].token) } : null;
};

// Extends a lease we still hold. False means it was lost (expired and taken over) - the caller must stop.
const renew = async (name, holder, token, ttlMs) => {
  await q('UPDATE scheduler_leases SET expires_at = DATE_ADD(NOW(3), INTERVAL :ttl MICROSECOND) WHERE name = :name AND holder = :holder AND token = :token AND expires_at >= NOW(3)', { name, holder, token, ttl: ttlMs * 1000 });
  // an unchanged row reports 0 affected, so confirm by reading rather than trusting the count
  const [rows] = await q('SELECT 1 AS held FROM scheduler_leases WHERE name = :name AND holder = :holder AND token = :token AND expires_at >= NOW(3)', { name, holder, token });
  return rows.length === 1;
};

// Ends our lease and records how the run went. Only affects the row if we still hold it.
const release = async (name, holder, token, { status, error = null, durationMs = null }) => {
  await q(
    `UPDATE scheduler_leases
        SET expires_at = DATE_SUB(NOW(3), INTERVAL 1 SECOND), last_finished_at = NOW(3), last_status = :status, last_error = :error, last_duration_ms = :durationMs, updated_at = NOW()
      WHERE name = :name AND holder = :holder AND token = :token`,
    { name, holder, token, status, error: error ? String(error).slice(0, 2000) : null, durationMs }
  );
};

const status = async () => {
  const [rows] = await q('SELECT name, holder, token, expires_at > NOW(3) AS running, last_started_at, last_finished_at, last_status, last_error, last_duration_ms, runs FROM scheduler_leases ORDER BY name', {});
  return rows.map((r) => ({ ...r, running: !!Number(r.running) }));
};

module.exports = { acquire, renew, release, status };
