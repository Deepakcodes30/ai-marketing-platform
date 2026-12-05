// What runs on one platform's schedule right after that platform's data is synced: find problems -> write a recommendation for each -> carry out only what the business
// has explicitly allowed the AI to do by itself. The same steps for Meta and for Google (each scheduler passes its own platform), so neither depends on the other's timing.
const { detectAndPersistAllCampaigns } = require('./anomalyDetection.service');
const { generateMissingRecommendationsForAll } = require('./anomalyRecommendation.service');
const { processAllForAutomation } = require('./optimizationExecution.service');

const runAdsPipeline = async ({ platform, label, ctx }) => {
  // Anomaly detection only makes sense against freshly-synced data, so it runs on the sync tick rather than on a schedule of its own.
  try {
    const result = await detectAndPersistAllCampaigns({ platform });
    if (result.newAnomaliesFound > 0) {
      console.log(`[${label}] detected ${result.newAnomaliesFound} new anomal${result.newAnomaliesFound === 1 ? 'y' : 'ies'} across ${result.campaignsChecked} campaign(s)`);
    }
  } catch (err) {
    console.error(`[${label}] anomaly detection run failed:`, err.message);
  }

  // Recommendations only make sense against anomalies that actually exist.
  try {
    const recResult = await generateMissingRecommendationsForAll({ platform });
    if (recResult.generated > 0) console.log(`[${label}] generated ${recResult.generated} new recommendation(s)`);
  } catch (err) {
    console.error(`[${label}] recommendation generation run failed:`, err.message);
  }

  // Auto-executes only where an organization has explicitly opted a specific action type into ai_executes (never launch_replacement). It changes real budgets and
  // pauses real ads, so it re-checks the scheduler lease before every action.
  try {
    const optResult = await processAllForAutomation({ assertHeld: ctx ? ctx.assertHeld : undefined, platform });
    if (optResult.processed > 0) console.log(`[${label}] processed ${optResult.processed} optimization action(s)`);
  } catch (err) {
    if (err.code === 'LEASE_LOST') throw err;
    console.error(`[${label}] optimization processing run failed:`, err.message);
  }
};

module.exports = { runAdsPipeline };
