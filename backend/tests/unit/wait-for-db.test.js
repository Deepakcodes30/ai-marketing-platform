// The container's start-up pre-check: it must fail loudly and clearly (never a blank error) when the database cannot be reached, and succeed when it can.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');

const run = (env) => spawnSync(process.execPath, [path.join(__dirname, '..', '..', 'scripts', 'wait-for-db.js')], {
  env: { PATH: process.env.PATH, NODE_ENV: 'production', DB_SSL: 'false', DB_WAIT_ATTEMPTS: '2', DB_WAIT_DELAY_MS: '50', ...env }, encoding: 'utf8',
});

test('an unreachable database: exits 1 and names the host, the port and the reason', () => {
  const r = run({ DB_HOST: '127.0.0.1', DB_PORT: '1', DB_NAME: 'x', DB_USER: 'root' });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /attempt 2\/2 failed: .*ECONNREFUSED/);
  assert.match(r.stdout, /host=127\.0\.0\.1 port=1 database=x user=root password=NOT SET/);
});

test('a missing DB_HOST is called out, and the password is never printed', () => {
  const r = run({ DB_PORT: '1', DB_NAME: 'x', DB_USER: 'root', DB_PASSWORD: 'super-secret-value' });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /DB_HOST is not set/);
  assert.ok(!r.stdout.includes('super-secret-value') && !r.stderr.includes('super-secret-value'));
  assert.match(r.stdout, /password=set/);
});
