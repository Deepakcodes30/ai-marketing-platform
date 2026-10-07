// Creates a clean test database and runs every migration into it. `npm test` runs this first.
require('../helpers/env');
const { execFileSync } = require('child_process');
const mysql = require('mysql2/promise');
const path = require('path');

(async () => {
  const { DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, DB_NAME } = process.env;
  const conn = await mysql.createConnection({ host: DB_HOST, port: Number(DB_PORT), user: DB_USER, password: DB_PASSWORD || undefined });
  await conn.query(`DROP DATABASE IF EXISTS \`${DB_NAME}\``);
  await conn.query(`CREATE DATABASE \`${DB_NAME}\` CHARACTER SET utf8mb4`);
  await conn.end();
  execFileSync(process.execPath, [path.join(__dirname, '..', '..', 'node_modules', 'sequelize-cli', 'lib', 'sequelize'), 'db:migrate', '--env', 'test'], { stdio: 'inherit', env: process.env, cwd: path.join(__dirname, '..', '..') });
  console.log(`[tests] database "${DB_NAME}" is ready`);
})().catch((err) => { console.error('[tests] could not prepare the test database:', err.message); process.exit(1); });
