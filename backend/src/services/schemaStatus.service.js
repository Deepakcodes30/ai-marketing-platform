// Is the database as new as the code? A database that is behind (a migration was added and never run) fails in confusing ways: every page that touches the
// new column or table answers 500, and the page just says "Try again". This service compares the migration files with the SequelizeMeta table so that the
// server can say so plainly: at start-up, in /health, and as the answer to a request that fails because of it.
const fs = require('fs');
const path = require('path');

const MIGRATIONS_DIR = path.join(__dirname, '..', 'db', 'migrations');
const CACHE_MS = 30 * 1000;
let cached = null; // { at, result }

const migrationFiles = () => fs.readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith('.js')).sort();

// { pending: [file names not yet applied], applied: n, total: n } - or { error } when the table cannot be read (a brand-new empty database has no SequelizeMeta).
const check = async ({ sequelize, force = false } = {}) => {
  const db = sequelize || require('../models').sequelize;
  if (!force && cached && Date.now() - cached.at < CACHE_MS) return cached.result;
  const files = migrationFiles();
  let result;
  try {
    const [rows] = await db.query('SELECT name FROM SequelizeMeta');
    const have = new Set(rows.map((r) => r.name));
    const pending = files.filter((f) => !have.has(f));
    result = { pending, applied: files.length - pending.length, total: files.length };
  } catch (err) {
    result = err && err.parent && err.parent.errno === 1146
      ? { pending: files, applied: 0, total: files.length } // no SequelizeMeta at all: nothing has been migrated
      : { error: 'unreadable', pending: [], applied: 0, total: files.length };
  }
  cached = { at: Date.now(), result };
  return result;
};

const forget = () => { cached = null; };

// The exact command to run, in words a person can follow. It names no table or column.
const FIX = 'npm run migrate';
const describe = (r) => {
  const n = (r && r.pending && r.pending.length) || 0;
  if (!n) return null;
  return `The database is ${n} migration${n === 1 ? '' : 's'} behind this version of the app (next: ${r.pending[0].replace(/\.js$/, '')}). Run "${FIX}" in the backend folder, then restart the server.`;
};

// MySQL says "unknown column" (1054) or "table doesn't exist" (1146) when the code is newer than the database. Sequelize wraps it as SequelizeDatabaseError.
const isSchemaError = (err) => {
  if (!err) return false;
  const errno = (err.parent && err.parent.errno) || (err.original && err.original.errno) || err.errno;
  if (errno === 1054 || errno === 1146) return true;
  return /^SequelizeDatabaseError$/.test(err.name || '') && /Unknown column|doesn't exist/i.test(String(err.message || ''));
};

module.exports = { check, forget, describe, isSchemaError, migrationFiles, FIX };
