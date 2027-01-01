const { Op } = require('sequelize');
const { GoogleAdAccount, MetaAdAccount, MarketingLearning, OrganizationMember, SocialAccount } = require('../models');
const contentDna = require('./contentDna');
const learning = require('./learning.service');
const outcomes = require('./actionOutcome.service');
const experiments = require('./experiment.service');
const cmo = require('./cmo.service');
const feedback = require('./customerFeedbackLearning.service');
const { startScheduler } = require('./schedulerRunner.service');
const { runAs } = require('../utils/requestContext.util');

const POLL_INTERVAL_MS = 24 * 60 * 60 * 1000; // daily: the ledger itself only counts one observation per 30 days, and assessments only change as conversions mature
let running = false;

// The scheduled run acts as the organisation's owner, so the same membership and role checks apply as for a manual click.
const ownerOf = async (organizationId) => {
  const m = await OrganizationMember.findOne({ where: { organizationId, role: 'owner' }, order: [['id', 'ASC']] });
  return m ? m.userId : null;
};

// Which organisations to refresh. Each place we look (Google accounts, Meta accounts, social accounts, the ledger itself) is read on its own: one of them being
// unreadable today (a database or Google-table fault, say) must not stop the organisations the others can find - least of all stop everyone's Meta and organic learning.
const organizationsToRefresh = async () => {
  const lookups = {
    google: () => GoogleAdAccount.unscoped().findAll({ where: { status: 'connected' }, attributes: ['organizationId'] }),
    meta: () => MetaAdAccount.unscoped().findAll({ where: { status: 'connected' }, attributes: ['organizationId'] }),
    social: () => SocialAccount.unscoped().findAll({ where: { status: 'connected' }, attributes: ['organizationId'] }),
    ledger: () => MarketingLearning.findAll({ attributes: ['organizationId'], group: ['organizationId'] }),
  };
  const found = [];
  for (const [name, lookup] of Object.entries(lookups)) {
    try { found.push(...(await lookup())); } catch (err) { console.error(`[learning.scheduler] could not list organisations from ${name}:`, err.message); }
  }
  const suspended = new Set(await require('./accountStatus.service').suspendedBusinessIds());
  return [...new Set(found.map((r) => r.organizationId))].filter((id) => !suspended.has(id));
};

const runLearningRefresh = async (ctx) => {
  if (running) return { skipped: true };
  running = true;
  const summary = { organizations: 0, failed: 0 };
  try {
    for (const organizationId of await organizationsToRefresh()) {
      ctx?.assertHeld();
      // everything below is paid for by this business's own learning loop, so provider calls made in it are attributed to it (and marked as system work)
      await runAs({ organizationId, job: 'learning.refresh' }, async () => {
      try {
        const userId = await ownerOf(organizationId);
        if (!userId) return; // (inside runAs: leaves this organisation only)
        // each step is isolated: a failed refresh must not stop campaigns being assessed, and vice versa
        // running experiments first: a concluded one writes its learnings into the ledger the refresh below then builds on
        await experiments.evaluateRunning(organizationId).catch((err) => { summary.failed += 1; console.error(`[learning.scheduler] experiments failed for org ${organizationId}:`, err.message); });
        // measure the posts first: the refresh below learns from what was just read, and the assessment judges posts whose numbers are now final
        // posts made outside this platform: the first run reads 90 days of history, later runs top up the last 30
        await contentDna.history.importOrg(organizationId).catch((err) => { summary.failed += 1; console.error(`[learning.scheduler] history import failed for org ${organizationId}:`, err.message); });
        await contentDna.insights.syncOrg(organizationId).catch((err) => { summary.failed += 1; console.error(`[learning.scheduler] post metrics failed for org ${organizationId}:`, err.message); });
        await contentDna.vision.readOrg(organizationId).catch((err) => { summary.failed += 1; console.error(`[learning.scheduler] picture reading failed for org ${organizationId}:`, err.message); });
        // a business that has told us about itself but never got a voice gets a draft one (a safety net for the save-time draft)
        await require('./brandVoice.service').ensureDraftVoice(organizationId, userId).catch((err) => { summary.failed += 1; console.error(`[learning.scheduler] voice draft failed for org ${organizationId}:`, err.message); });
        // customer comments and messages become customer language (and the report is refreshed when there is enough new feedback) before anything reads the Business Brain
        await feedback.learnOrg(organizationId, userId).catch((err) => { summary.failed += 1; console.error(`[learning.scheduler] customer feedback failed for org ${organizationId}:`, err.message); });
        await learning.refreshLedger(organizationId, userId).catch((err) => { summary.failed += 1; console.error(`[learning.scheduler] refresh failed for org ${organizationId}:`, err.message); });
        await contentDna.assess.assessOrg(organizationId).catch((err) => { summary.failed += 1; console.error(`[learning.scheduler] post assessment failed for org ${organizationId}:`, err.message); });
        await outcomes.measureOutcomes(organizationId, userId).catch((err) => { summary.failed += 1; console.error(`[learning.scheduler] outcome measurement failed for org ${organizationId}:`, err.message); });
        await learning.assessMetaCampaigns(organizationId, userId).catch((err) => { summary.failed += 1; console.error(`[learning.scheduler] meta assessment failed for org ${organizationId}:`, err.message); });
        await learning.assessGoogleCampaigns(organizationId, userId).catch((err) => { summary.failed += 1; console.error(`[learning.scheduler] assessment failed for org ${organizationId}:`, err.message); });
        // last: the CMO's plan reads everything the steps above just updated
        await cmo.generatePlan(organizationId).catch((err) => { summary.failed += 1; console.error(`[learning.scheduler] CMO plan failed for org ${organizationId}:`, err.message); });
        summary.organizations += 1;
      } catch (err) {
        summary.failed += 1;
        console.error(`[learning.scheduler] org ${organizationId} failed:`, err.message);
      }
      });
    }
    if (summary.organizations > 0) console.log(`[learning.scheduler] refreshed ${summary.organizations} organization(s), ${summary.failed} step failure(s)`);
  } finally {
    running = false;
  }
  return summary;
};

const startLearningScheduler = () => {
  console.log(`[learning.scheduler] starting learning-ledger refresh (every ${POLL_INTERVAL_MS / 1000 / 60 / 60}h)`);
  return startScheduler({ name: 'learning.refresh', intervalMs: POLL_INTERVAL_MS, run: runLearningRefresh });
};

module.exports = { startLearningScheduler, runLearningRefresh, organizationsToRefresh };
