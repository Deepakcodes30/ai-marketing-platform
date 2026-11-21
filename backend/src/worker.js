// A background-jobs process with no web server. Run one (or several - the leases make that safe) and set RUN_SCHEDULERS=false on the API instances:
//   API instances:  RUN_SCHEDULERS=false node src/server.js
//   worker:         node src/worker.js
require('./utils/httpErrorLog.util'); // logged axios errors print as a summary, never the request or response body
require('./utils/fonts.util').ensureBundledFonts(); // the worker also draws slides and video frames
const { sequelize } = require('./models');
const { startAllSchedulers } = require('./services/schedulers');
const { shutdown, HOLDER } = require('./services/schedulerRunner.service');

const start = async () => {
  try {
    await sequelize.authenticate();
    console.log(`[worker] database connected; this process is ${HOLDER}`);
    startAllSchedulers();
  } catch (err) {
    console.error('[worker] unable to start:', err);
    process.exit(1);
  }
};

const stop = async (signal) => {
  console.log(`[worker] ${signal} received - finishing running jobs, then exiting`);
  await shutdown();
  await sequelize.close().catch(() => {});
  process.exit(0);
};
process.on('SIGTERM', () => stop('SIGTERM'));
process.on('SIGINT', () => stop('SIGINT'));

start();
