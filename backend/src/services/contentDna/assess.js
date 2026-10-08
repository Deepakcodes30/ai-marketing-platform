// Score: did the posts that FOLLOWED a learning do better? Closes the loop: Create -> Publish -> Measure -> Learn -> Generate -> Score.
//
// A post is judged once, when its numbers are final (7+ days after publishing), against the average of the brand's OTHER measured posts on the same platform and basis.
// One organic post is noisy, so the bar is wide: 1.5x the usual is BETTER, below two thirds of it is WORSE, anything between is SIMILAR. The verdict goes to every learning
// that post was given through the ledger's own rule - and the ledger only moves a status after TWO such posts agree, so one lucky or unlucky post changes nothing.
const { Op } = require('sequelize');
const { PostPerformance, LearningApplication, MarketingLearning } = require('../../models');
const ledger = require('../learningLedger.service');
const { STEERING_TARGET } = require('./lineage');
const { WINDOW } = require('./insights');

const T = { BETTER: 1.5, WORSE: 1 / 1.5, MIN_BASELINE_POSTS: 5, MIN_PER_GROUP: 5 };
const DAY = 864e5;
const plain = (row) => (row && row.get ? row.get({ plain: true }) : row);
const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;

const verdictFor = (ratio) => (ratio >= T.BETTER ? 'BETTER' : ratio <= T.WORSE ? 'WORSE' : 'SIMILAR');

const assessOrg = async (organizationId, { now = new Date() } = {}) => {
  const all = await PostPerformance.findAll({ where: { organizationId, engagementRate: { [Op.ne]: null } } });
  const finals = all.filter((p) => p.metricsSyncedAt && p.publishedAt && new Date(p.metricsSyncedAt) - new Date(p.publishedAt) >= WINDOW.FINAL_AFTER_DAYS * DAY);
  const pending = finals.filter((p) => !p.assessedAt && p.lineage && p.lineage.steered);
  const out = { assessed: 0, learningsUpdated: 0, notEnoughBaseline: 0 };
  for (const p of pending) {
    const others = all.filter((o) => o.id !== p.id && o.platform === p.platform && o.basis === p.basis).map((o) => o.engagementRate);
    if (others.length < T.MIN_BASELINE_POSTS || !(mean(others) > 0)) { out.notEnoughBaseline += 1; continue; }
    const verdict = verdictFor(p.engagementRate / mean(others));
    const apps = await LearningApplication.findAll({ where: { organizationId, targetType: STEERING_TARGET, targetId: p.lineage.calendarEntryId }, include: [{ model: MarketingLearning, as: 'learning' }] });
    for (const a of apps) {
      if (!a.learning) continue;
      const next = ledger.applyAssessment(plain(a.learning), verdict, now);
      await a.learning.update({ appliedCount: next.appliedCount, betterCount: next.betterCount, worseCount: next.worseCount, status: next.status });
      out.learningsUpdated += 1;
    }
    await p.update({ assessedAt: now, verdict });
    out.assessed += 1;
  }
  return out;
};

// Is the loop working? Counts and a plain statement - nothing until each side has enough posts.
const scorecard = async (organizationId) => {
  const rows = await PostPerformance.findAll({ where: { organizationId, engagementRate: { [Op.ne]: null } } });
  const final = rows.filter((p) => p.metricsSyncedAt && p.publishedAt && new Date(p.metricsSyncedAt) - new Date(p.publishedAt) >= WINDOW.FINAL_AFTER_DAYS * DAY);
  const byPlat = {};
  for (const p of final) (byPlat[`${p.platform}|${p.basis}`] = byPlat[`${p.platform}|${p.basis}`] || []).push(p.engagementRate);
  const idx = (p) => { const g = byPlat[`${p.platform}|${p.basis}`]; return g.length >= 3 && mean(g) > 0 ? p.engagementRate / mean(g) : null; };
  const side = (steered) => { const v = final.filter((p) => !!(p.lineage && p.lineage.steered) === steered).map(idx).filter((x) => x !== null); return { n: v.length, avgIndex: v.length ? Math.round(mean(v) * 100) / 100 : null }; };
  const followed = side(true); const unsteered = side(false);
  const decided = rows.filter((p) => p.verdict);
  const verdicts = { better: 0, similar: 0, worse: 0 };
  for (const p of decided) verdicts[p.verdict.toLowerCase()] += 1;
  let statement;
  if (followed.n < T.MIN_PER_GROUP || unsteered.n < T.MIN_PER_GROUP) statement = `Too early to say whether following the learnings helps: ${followed.n} measured post${followed.n === 1 ? '' : 's'} followed them and ${unsteered.n} did not; at least ${T.MIN_PER_GROUP} of each are needed. This is not a controlled experiment - topics, timing and audience changed between posts.`;
  else statement = `Posts that followed the learnings averaged ${followed.avgIndex}x the usual engagement for their platform (${followed.n} posts); posts that did not averaged ${unsteered.avgIndex}x (${unsteered.n} posts). Each post is compared only with posts measured the same way (by reach, impressions or followers). This is not a controlled experiment - topics, timing and audience changed between posts.`;
  return { statement, followed, notFollowed: unsteered, verdicts, measuredPosts: rows.length, finalPosts: final.length };
};

module.exports = { assessOrg, scorecard, verdictFor, THRESHOLDS: T };
