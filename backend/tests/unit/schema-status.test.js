require('../helpers/env');
const { test, describe, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const schemaStatus = require('../../src/services/schemaStatus.service');
const errorHandler = require('../../src/middlewares/errorHandler.middleware');

const files = schemaStatus.migrationFiles();
const fakeDb = (applied) => ({ query: async () => [applied.map((name) => ({ name }))] });
const res = () => { const r = { code: null, body: null }; r.status = (c) => { r.code = c; return r; }; r.json = (b) => { r.body = b; return r; }; return r; };
const unknownColumn = () => Object.assign(new Error("Unknown column 'MarketingGoal.status' in 'field list'"), { name: 'SequelizeDatabaseError', parent: { errno: 1054 } });

describe('a database that is behind the code is reported, not hidden behind "Something went wrong"', () => {
  beforeEach(() => schemaStatus.forget());

  test('lists the migrations that have not been run', async () => {
    const r = await schemaStatus.check({ sequelize: fakeDb(files.slice(0, -2)), force: true });
    assert.deepEqual(r.pending, files.slice(-2));
    assert.match(schemaStatus.describe(r), /2 migrations behind/); assert.match(schemaStatus.describe(r), /npm run migrate/);
  });
  test('a fully migrated database reports nothing', async () => {
    const r = await schemaStatus.check({ sequelize: fakeDb(files), force: true });
    assert.equal(r.pending.length, 0); assert.equal(schemaStatus.describe(r), null);
  });
  test('a database with no migration table at all is behind by everything', async () => {
    const db = { query: async () => { throw Object.assign(new Error('no table'), { parent: { errno: 1146 } }); } };
    assert.equal((await schemaStatus.check({ sequelize: db, force: true })).pending.length, files.length);
  });
  test('recognises the two MySQL errors that mean "code newer than database"', () => {
    assert.equal(schemaStatus.isSchemaError(unknownColumn()), true);
    assert.equal(schemaStatus.isSchemaError(Object.assign(new Error("Table 'x.strategies' doesn't exist"), { name: 'SequelizeDatabaseError', parent: { errno: 1146 } })), true);
    assert.equal(schemaStatus.isSchemaError(Object.assign(new Error('Deadlock'), { name: 'SequelizeDatabaseError', parent: { errno: 1213 } })), false);
    assert.equal(schemaStatus.isSchemaError(new Error('boom')), false);
  });
  test('the error handler answers 503 SCHEMA_OUT_OF_DATE with the fix, and no SQL', async () => {
    const orig = console.error; console.error = () => {};
    try {
      const r = res();
      await errorHandler(unknownColumn(), { method: 'GET', originalUrl: '/api/v1/x' }, r, () => {});
      assert.equal(r.code, 503); assert.equal(r.body.error.code, 'SCHEMA_OUT_OF_DATE');
      assert.doesNotMatch(r.body.error.message, /MarketingGoal|SELECT|field list/);
      assert.match(r.body.error.message, /npm run migrate/);
    } finally { console.error = orig; }
  });
  test('any other unexpected error is still a plain 500', async () => {
    const orig = console.error; console.error = () => {};
    try { const r = res(); await errorHandler(new Error('boom'), { method: 'GET', originalUrl: '/x' }, r, () => {}); assert.equal(r.code, 500); assert.equal(r.body.error.code, 'INTERNAL_ERROR'); } finally { console.error = orig; }
  });
});
