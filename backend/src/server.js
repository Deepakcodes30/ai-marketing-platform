const app = require('./app');
const env = require('./config/env');
const { sequelize } = require('./models');
const { startAutoPublishScheduler } = require('./services/socialPost.scheduler');
const { startInboxScheduler } = require('./services/inbox.scheduler');
const { startSocialGrowthScheduler } = require('./services/socialGrowth.scheduler');
const { startMetaAdsScheduler } = require('./services/metaAds.scheduler');
const { startWeeklyReportScheduler } = require('./services/weeklyReport.scheduler');
const { startGoogleAdsScheduler } = require('./services/googleAds.scheduler');
const { describeSandbox } = require('./services/mediaSandbox.service');

const start = async () => {
  try {
    await sequelize.authenticate();
    console.log('Database connection established.');

    app.listen(env.port, () => {
      console.log(`Server running on port ${env.port} [${env.nodeEnv}]`);
      console.log(describeSandbox());
    });

    startAutoPublishScheduler();
    startInboxScheduler();
    startSocialGrowthScheduler();
    startMetaAdsScheduler();
    startWeeklyReportScheduler();
    startGoogleAdsScheduler();
  } catch (err) {
    console.error('Unable to start server:', err);
    process.exit(1);
  }
};

start();
