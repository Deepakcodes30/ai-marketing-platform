const app = require('./app');
const env = require('./config/env');
const { sequelize } = require('./models');
const { startAutoPublishScheduler } = require('./services/socialPost.scheduler');
const { startInboxScheduler } = require('./services/inbox.scheduler');
const { startSocialGrowthScheduler } = require('./services/socialGrowth.scheduler');
const { startMetaAdsScheduler } = require('./services/metaAds.scheduler');
const { startWeeklyReportScheduler } = require('./services/weeklyReport.scheduler');
const { startGoogleAdsScheduler } = require('./services/googleAds.scheduler');
const { startLearningScheduler } = require('./services/learning.scheduler');
const { describeSandbox } = require('./services/mediaSandbox.service');

const start = async () => {
  try {
    await sequelize.authenticate();
    console.log('Database connection established.');

    app.listen(env.port, () => {
      console.log(`Server running on port ${env.port} [${env.nodeEnv}]`);
      console.log(describeSandbox());
      console.log(`Google Ads API: ${env.google.adsApiVersion}${env.google.adsDeveloperToken ? ' (developer-token header configured - optional since 2026-09-09)' : ''}`);
    });

    startAutoPublishScheduler();
    startInboxScheduler();
    startSocialGrowthScheduler();
    startMetaAdsScheduler();
    startWeeklyReportScheduler();
    startGoogleAdsScheduler();
    startLearningScheduler();
  } catch (err) {
    console.error('Unable to start server:', err);
    process.exit(1);
  }
};

start();
