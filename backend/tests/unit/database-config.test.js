// In production the database connection must be encrypted and verified, unless DB_SSL=false is set on purpose (a database on a private network that offers no TLS).
const { test } = require('node:test');
const assert = require('node:assert/strict');

const load = (env) => {
  const saved = { ...process.env };
  Object.assign(process.env, env);
  for (const k of Object.keys(env)) if (env[k] === undefined) delete process.env[k];
  delete require.cache[require.resolve('../../src/config/database')];
  try { return require('../../src/config/database').production; } finally { process.env = saved; delete require.cache[require.resolve('../../src/config/database')]; }
};

test('production is encrypted and verified by default', () => {
  const c = load({ DB_SSL: undefined });
  assert.equal(c.dialectOptions.ssl.require, true);
  assert.equal(c.dialectOptions.ssl.rejectUnauthorized, true);
});

test('only the exact value false turns encryption off', () => {
  assert.deepEqual(load({ DB_SSL: 'false' }).dialectOptions, {});
  for (const v of ['0', 'no', 'off', 'FALSE', '', 'true']) assert.equal(load({ DB_SSL: v }).dialectOptions.ssl.require, true, `DB_SSL=${v} must keep TLS on`);
});

test('production does not log SQL (it carries personal data) unless DB_LOG=true', () => {
  assert.equal(load({ DB_LOG: undefined }).logging, false);
  assert.equal(load({ DB_LOG: 'false' }).logging, false);
  assert.equal(typeof load({ DB_LOG: 'true' }).logging, 'function');
});
