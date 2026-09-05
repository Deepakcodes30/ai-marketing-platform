const { generateWeeklyReportsForAll } = require('./weeklyReport.service');

const POLL_INTERVAL_MS = 24 * 60 * 60 * 1000; // once a day - report generation itself only creates a report for orgs whose last one is 7+ days old, so a daily check is enough granularity without needing exact weekly timing.

const runWeeklyReportCheck = async () => {
  try {
    const result = await generateWeeklyReportsForAll();
    if (result.generated > 0) {
      console.log(`[weeklyReport.scheduler] generated ${result.generated} weekly report(s)`);
    }
  } catch (err) {
    console.error('[weeklyReport.scheduler] run failed:', err.message);
  }
};

const startWeeklyReportScheduler = () => {
  console.log(`[weeklyReport.scheduler] starting daily due-report check (every ${POLL_INTERVAL_MS / 1000 / 60 / 60}h)`);
  setInterval(runWeeklyReportCheck, POLL_INTERVAL_MS);
};

module.exports = { startWeeklyReportScheduler, runWeeklyReportCheck };
