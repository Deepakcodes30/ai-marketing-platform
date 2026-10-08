// Content DNA: Create -> Publish -> Measure -> Learn -> Generate better content.
//   insights   Measure   reads each published post's real results from Meta and tags the post (hook style, visual, format, offer, ...)
//   analyze    Learn     which qualities go with better results, fairly compared; the ledger earns each one its status over time
//   guidance   Generate  hands what earned trust to the generators, keeping exploration slots, and records what each piece was given
//   assess     Score     later judges the posts that followed a learning
const { Op } = require('sequelize');
const { PostPerformance, SocialPost, MarketingLearning } = require('../../models');
const { assertMembership } = require('../organizationAccess.service');
const insights = require('./insights');
const analyze = require('./analyze');
const assess = require('./assess');
const guidance = require('./guidance');
const env = require('../../config/env');

const EDITOR_ROLES = ['owner', 'admin', 'editor'];
const STATUS_ORDER = { confirmed: 0, supported: 1, hypothesis: 2, contradicted: 3, retired: 4 };

// Measure -> Learn -> Score for one organisation. Each step is isolated: a failed read must not stop the rest.
const refresh = async (organizationId, userId, { now = new Date() } = {}) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const learning = require('../learning.service'); // late: learning.service reads this module's analysis too
  const result = { sync: null, ledger: null, assessment: null, errors: [] };
  try { result.sync = await insights.syncOrg(organizationId, { now }); } catch (err) { result.errors.push(`sync: ${err.message}`); }
  try { result.ledger = await learning.refreshOrganic(organizationId, { now }); } catch (err) { result.errors.push(`learn: ${err.message}`); }
  try { result.assessment = await assess.assessOrg(organizationId, { now }); } catch (err) { result.errors.push(`score: ${err.message}`); }
  return result;
};

const overview = async (organizationId, userId) => {
  await assertMembership(organizationId, userId);
  const [analysis, card, learnings, preview] = await Promise.all([
    analyze.analyseOrg(organizationId),
    assess.scorecard(organizationId),
    MarketingLearning.findAll({ where: { organizationId, platform: 'organic' } }),
    guidance.forOrg(organizationId),
  ]);
  return {
    enabled: env.contentDna.enabled,
    exploreEvery: env.contentDna.exploreEvery,
    analysis,
    learnings: learnings.sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status]).map((l) => ({ id: l.id, dimension: l.dimension, value: l.value, kind: l.kind, status: l.status, claim: l.claim, evidence: l.evidence, observations: l.observations, replications: l.replications, appliedCount: l.appliedCount, betterCount: l.betterCount, worseCount: l.worseCount, lastObservedAt: l.lastObservedAt })),
    loop: card,
    generatorSees: { summary: preview.sentence, text: preview.text || null },
    limits: [
      'These are associations in your own posts, not proven causes: topic, timing and audience change from post to post.',
      'Only posts published through this platform are measured. Posts made elsewhere are not.',
      'A pattern needs at least 3 posts, a 20% difference and then to be seen again in a later 30-day window before it steers anything.',
      `Every ${env.contentDna.exploreEvery}th piece deliberately steps outside the pattern so new ideas keep getting tested.`,
    ],
  };
};

const listPosts = async (organizationId, userId, { limit = 50 } = {}) => {
  await assertMembership(organizationId, userId);
  const rows = await PostPerformance.findAll({ where: { organizationId }, order: [['publishedAt', 'DESC']], limit: Math.min(100, Math.max(1, limit)) });
  const posts = rows.length ? await SocialPost.findAll({ where: { id: { [Op.in]: rows.map((r) => r.socialPostId) }, organizationId }, attributes: ['id', 'caption', 'mediaUrls'] }) : [];
  const by = new Map(posts.map((p) => [p.id, p]));
  return {
    posts: rows.map((r) => ({
      id: r.id, socialPostId: r.socialPostId, platform: r.platform, publishedAt: r.publishedAt, caption: ((by.get(r.socialPostId) || {}).caption || '').slice(0, 160),
      reach: r.reach, likes: r.likes, comments: r.comments, shares: r.shares, saves: r.saves, engagements: r.engagements, engagementRate: r.engagementRate, basis: r.basis,
      attributes: r.attributes || {}, followedLearnings: !!(r.lineage && r.lineage.steered), verdict: r.verdict, metricsSyncedAt: r.metricsSyncedAt,
    })),
  };
};

module.exports = { refresh, overview, listPosts, insights, analyze, assess, guidance };
