// Deletes admin sessions that ended more than 30 days ago. Who signed in, when and from where stays in the audit log.
const { cleanSessions } = require('./admin/access.service');
const { startScheduler } = require('./schedulerRunner.service');

const INTERVAL_MS = 24 * 60 * 60 * 1000;
const run = async () => { const n = await cleanSessions(); if (n) console.log(JSON.stringify({ event: 'admin_sessions_cleaned', deleted: n })); }; // a failure is recorded by the runner

module.exports = { startAdminSessionScheduler: () => startScheduler({ name: 'admin.sessions', intervalMs: INTERVAL_MS, run }), run };
