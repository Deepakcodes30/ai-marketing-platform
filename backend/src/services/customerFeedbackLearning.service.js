// Customer feedback teaches the AI without anyone pressing a button.
// Each day, for every business with a connected inbox:
//   1. new comments and messages (never spam) are added to customer language (inbox.importToLanguageIntelligence: only items not yet imported, so it is safe to repeat)
//   2. the customer-language report is re-analysed when there is enough NEW feedback since the last report (or there is no report yet) - and not more than once a week,
//      so a quiet inbox costs nothing and a busy one is bounded to one analysis per week.
// The report is what the Business Brain hands to every generator as "customer language", so this is what makes feedback reach captions, hooks, scripts, planners and strategies.

const { CustomerLanguageEntry, CustomerLanguageReport } = require('../models');
const inbox = require('./inbox.service');
const customerLanguage = require('./customerLanguage.service');

const MIN_NEW_ENTRIES = 5;       // fewer than this since the last report is not enough to change what it says
const MIN_DAYS_BETWEEN = 7;      // at most one analysis a week per business
const DAY_MS = 24 * 60 * 60 * 1000;

const learnOrg = async (organizationId, userId, { now = new Date() } = {}) => {
  const imported = await inbox.importToLanguageIntelligence(organizationId, userId);
  const last = await CustomerLanguageReport.findOne({ where: { organizationId }, order: [['createdAt', 'DESC']] });
  const total = await CustomerLanguageEntry.count({ where: { organizationId } });
  // new since the last report = how many entries there are now compared with how many that report was made from (timestamps are only to the second, a count is exact)
  const fresh = last ? Math.max(0, total - Number(last.entryCount || 0)) : total;

  const tooSoon = last && now.getTime() - new Date(last.createdAt).getTime() < MIN_DAYS_BETWEEN * DAY_MS;
  const enough = last ? fresh >= MIN_NEW_ENTRIES : total >= 3; // (3 is the least analyzeLanguage accepts)
  if (tooSoon || !enough) return { imported: imported.importedCount, analysed: false, reason: tooSoon ? 'analysed within the last week' : 'not enough new feedback yet' };

  const report = await customerLanguage.analyzeLanguage(organizationId, userId);
  return { imported: imported.importedCount, analysed: true, reportId: report.id, entries: report.entryCount };
};

module.exports = { learnOrg, MIN_NEW_ENTRIES, MIN_DAYS_BETWEEN };
