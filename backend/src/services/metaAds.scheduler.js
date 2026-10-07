const { syncAllAdAccounts } = require('./metaAds.service');
const { detectAndPersistAllCampaigns } = require('./anomalyDetection.service');
const { generateMissingRecommendationsForAll } = require('./anomalyRecommendation.service');
const { processAllForAutomation } = require('./optimizationExecution.service');
const { startScheduler } = require('./schedulerRunner.service');

const POLL_INTERVAL_MS = 30 * 60 * 1000; // 30 minutes - more time-sensitive than follower counts (spend/performance changes through the day), less urgent than the inbox

const runSync = async (ctx) => {
  try {
    const count = await syncAllAdAccounts();
    if (count > 0) console.log(`[metaAds.scheduler] synced ${count} ad account(s)`);
  } catch (err) {
    console.error('[metaAds.scheduler] sync run failed:', err.message);
  }

  // Runs right after sync, on the same cadence - anomaly detection only
  // makes sense against freshly-synced data, so there's no separate
  // scheduler for this rather than piggybacking on the sync tick.
  try {
    const result = await detectAndPersistAllCampaigns();
    if (result.newAnomaliesFound > 0) {
      console.log(`[metaAds.scheduler] detected ${result.newAnomaliesFound} new anomal${result.newAnomaliesFound === 1 ? 'y' : 'ies'} across ${result.campaignsChecked} campaign(s)`);
    }
  } catch (err) {
    console.error('[metaAds.scheduler] anomaly detection run failed:', err.message);
  }

  // Recommendations only make sense against anomalies that actually
  // exist, so this runs right after detection, same cadence.
  try {
    const recResult = await generateMissingRecommendationsForAll();
    if (recResult.generated > 0) {
      console.log(`[metaAds.scheduler] generated ${recResult.generated} new recommendation(s)`);
    }
  } catch (err) {
    console.error('[metaAds.scheduler] recommendation generation run failed:', err.message);
  }

  // Processes every active anomaly's recommendation against each org's
  // real, configured automation settings - only ever auto-executes where
  // an organization has explicitly opted a specific action type into
  // ai_executes, and never for launch_replacement regardless.
  try {
    // this step changes real budgets and pauses real ads: it re-checks the lease before every action
    const optResult = await processAllForAutomation({ assertHeld: ctx ? ctx.assertHeld : undefined });
    if (optResult.processed > 0) {
      console.log(`[metaAds.scheduler] processed ${optResult.processed} optimization action(s)`);
    }
  } catch (err) {
    if (err.code === 'LEASE_LOST') throw err;
    console.error('[metaAds.scheduler] optimization processing run failed:', err.message);
  }
};

const startMetaAdsScheduler = () => {
  console.log(`[metaAds.scheduler] starting ad account sync poller (every ${POLL_INTERVAL_MS / 1000 / 60}min)`);
  return startScheduler({ name: 'metaAds.sync', intervalMs: POLL_INTERVAL_MS, run: runSync });
};

module.exports = { startMetaAdsScheduler, runSync };
