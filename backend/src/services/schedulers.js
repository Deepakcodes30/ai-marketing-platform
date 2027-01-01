// Every background job, started from one place - so the API process and the dedicated worker start exactly the same set.
const { startAutoPublishScheduler } = require('./socialPost.scheduler');
const { startInboxScheduler } = require('./inbox.scheduler');
const { startSocialGrowthScheduler } = require('./socialGrowth.scheduler');
const { startSocialTokenRefreshScheduler } = require('./socialTokenRefresh.scheduler');
const { startMetaAdsScheduler } = require('./metaAds.scheduler');
const { startWeeklyReportScheduler } = require('./weeklyReport.scheduler');
const { startHealthScoreScheduler } = require('./healthScore.scheduler');
const { startGoogleAdsScheduler } = require('./googleAds.scheduler');
const { startLearningScheduler } = require('./learning.scheduler');
const { startCreditScheduler } = require('./credit.scheduler');
const { startBillingScheduler } = require('./billing.scheduler');
const { startBillingAuditScheduler } = require('./billingAudit.scheduler');
const { startStoreOrdersScheduler } = require('./storeOrders.scheduler');
const { startAdminSessionScheduler } = require('./adminSession.scheduler');
const { startContentBatchScheduler } = require('./contentBatch.scheduler');

const startAllSchedulers = () => {
  startAutoPublishScheduler();
  startInboxScheduler();
  startSocialGrowthScheduler();
  startSocialTokenRefreshScheduler();
  startMetaAdsScheduler();
  startHealthScoreScheduler();
  startWeeklyReportScheduler();
  startGoogleAdsScheduler();
  startLearningScheduler();
  startCreditScheduler();
  startBillingScheduler();
  startBillingAuditScheduler();
  startStoreOrdersScheduler();
  startContentBatchScheduler();
  startAdminSessionScheduler();
};

module.exports = { startAllSchedulers };
