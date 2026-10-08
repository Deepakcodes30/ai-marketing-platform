// Content DNA: Create -> Publish -> Measure -> Learn -> Generate better content.
//   insights   Measure   reads each published post's real results from Meta and tags the post (hook style, visual, format, offer, ...)
//   analyze    Learn     which qualities go with better results, fairly compared; the ledger earns each one its status over time
//   guidance   Generate  hands what earned trust to the generators, keeping exploration slots, and records what each piece was given
//   assess     Score     later judges the posts that followed a learning
const { Op } = require('sequelize');
const { PostPerformance, SocialPost, SocialAccount, MarketingLearning } = require('../../models');
const { assertMembership } = require('../organizationAccess.service');
const insights = require('./insights');
const history = require('./history');
const { DIMENSIONS } = require('./tags');
const basisLib = require('./basis');
const analyze = require('./analyze');
const assess = require('./assess');
const guidance = require('./guidance');
const vision = require('./vision');
const env = require('../../config/env');

const EDITOR_ROLES = ['owner', 'admin', 'editor'];
const STATUS_ORDER = { confirmed: 0, supported: 1, hypothesis: 2, contradicted: 3, retired: 4 };

// Measure -> Learn -> Score for one organisation. Each step is isolated: a failed read must not stop the rest.
const refresh = async (organizationId, userId, { now = new Date(), importHistory = true } = {}) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const learning = require('../learning.service'); // late: learning.service reads this module's analysis too
  const result = { history: null, sync: null, vision: null, ledger: null, assessment: null, errors: [] };
  // first: posts the brand already has on Instagram / Facebook, with their results
  if (importHistory) { try { result.history = await history.importOrg(organizationId, { now }); } catch (err) { result.errors.push(`import: ${err.message}`); } }
  try { result.sync = await insights.syncOrg(organizationId, { now }); } catch (err) { result.errors.push(`sync: ${err.message}`); }
  try { result.vision = await vision.readOrg(organizationId, { now }); } catch (err) { result.errors.push(`vision: ${err.message}`); }
  try { result.ledger = await learning.refreshOrganic(organizationId, { now }); } catch (err) { result.errors.push(`learn: ${err.message}`); }
  try { result.assessment = await assess.assessOrg(organizationId, { now }); } catch (err) { result.errors.push(`score: ${err.message}`); }
  return result;
};

// Pull in the brand's existing Instagram / Facebook posts (last 90 days by default) and learn from them straight away.
const importAndLearn = async (organizationId, userId, opts = {}) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const learning = require('../learning.service');
  const out = { history: null, vision: null, ledger: null, errors: [] };
  try { out.history = await history.importOrg(organizationId, { now: new Date(), ...opts }); } catch (err) { out.errors.push(`import: ${err.message}`); }
  try { out.vision = await vision.readOrg(organizationId, { now: new Date() }); } catch (err) { out.errors.push(`vision: ${err.message}`); }
  try { out.ledger = await learning.refreshOrganic(organizationId, { now: new Date() }); } catch (err) { out.errors.push(`learn: ${err.message}`); }
  return out;
};

const USABLE = new Set(['supported', 'confirmed']);
// Plain recommendations from what the posts show right now. `steering` says whether the ledger already trusts it enough to steer generation.
const recommendationsFrom = (analysis, learnings) => {
  const status = new Map(learnings.map((l) => [`${l.dimension}|${l.value}`, l.status]));
  return (analysis.observations || [])
    .map((o) => ({ type: o.kind === 'WORKED' ? 'lean_into' : 'avoid', dimension: o.dimension, value: o.value, text: `${o.kind === 'WORKED' ? 'Lean into' : 'Go easier on'} ${DIMENSIONS[o.dimension].phrase(o.value)}`, n: o.evidence.n, versusRest: o.evidence.ratio, steering: USABLE.has(status.get(`${o.dimension}|${o.value}`)) }))
    .sort((a, b) => Math.abs(Math.log(b.versusRest)) - Math.abs(Math.log(a.versusRest)));
};

// "Your last 90 days of content suggests that..." - said only when there is something to say.
const headlineFrom = (analysis, recs) => {
  if (!analysis.sufficientData) return null;
  const days = analysis.spanDays || 0; const s = analysis.sources || { imported: 0, platform: 0 };
  const where = s.imported && s.platform ? `${s.imported} from your Instagram/Facebook history and ${s.platform} published here` : s.imported ? 'from your Instagram/Facebook history' : 'published here';
  const good = recs.filter((r) => r.type === 'lean_into').slice(0, 3).map((r) => DIMENSIONS[r.dimension].phrase(r.value));
  const bad = recs.filter((r) => r.type === 'avoid').slice(0, 2).map((r) => DIMENSIONS[r.dimension].phrase(r.value));
  const list = (a) => (a.length > 1 ? `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}` : a[0]);
  const bits = [];
  if (good.length) bits.push(`${list(good)} did best`);
  if (bad.length) bits.push(`${list(bad)} did worse`);
  const lead = `Your last ${days} days of content (${analysis.postsCompared} posts, ${where}) suggests that`;
  const how = analysis.basisLabel ? ` Rates are engagement rates compared ${analysis.basisLabel}.` : '';
  return bits.length ? `${lead} ${bits.join(', while ')}.${how}` : `${lead} nothing stands out yet: your posts perform much alike.${how}`;
};

const overview = async (organizationId, userId) => {
  await assertMembership(organizationId, userId);
  const [analysis, card, learnings, preview] = await Promise.all([
    analyze.analyseOrg(organizationId),
    assess.scorecard(organizationId),
    MarketingLearning.findAll({ where: { organizationId, platform: 'organic' } }),
    guidance.forOrg(organizationId),
  ]);
  const learningRows = learnings.map((l) => ({ dimension: l.dimension, value: l.value, status: l.status }));
  const recommendations = recommendationsFrom(analysis, learningRows);
  const accounts = await SocialAccount.unscoped().findAll({ where: { organizationId, status: 'connected' }, attributes: ['id', 'platform', 'accountName'] });
  const visionSummary = await vision.summary(organizationId);
  const importedCount = await PostPerformance.count({ where: { organizationId, source: 'imported' } });
  return {
    enabled: env.contentDna.enabled,
    history: { connectedAccounts: accounts.map((a) => ({ id: a.id, platform: a.platform, name: a.accountName })), importedPosts: importedCount, canImport: accounts.length > 0 },
    headline: headlineFrom(analysis, recommendations),
    recommendations,
    vision: { enabled: env.contentDna.vision, perRun: env.contentDna.visionPerRun, ...visionSummary, note: 'A vision model looks at each published picture once and records what it actually shows. Planned tags (from the brief) and seen tags (from the picture) are learned from separately.' },
    exploreEvery: env.contentDna.exploreEvery,
    analysis,
    rateBases: { inUse: Object.entries(analysis.basisByPlatform || {}).map(([platform, b]) => ({ platform, metricBasis: b, label: basisLib.rateLabel(b), meaning: basisLib.explain(b) })), note: 'A rate is only ever compared with rates measured the same way. Posts measured another way are counted but left out of the comparison.' },
    learnings: learnings.sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status]).map((l) => ({ id: l.id, dimension: l.dimension, value: l.value, kind: l.kind, status: l.status, claim: l.claim, evidence: l.evidence, observations: l.observations, replications: l.replications, appliedCount: l.appliedCount, betterCount: l.betterCount, worseCount: l.worseCount, lastObservedAt: l.lastObservedAt })),
    loop: card,
    generatorSees: { summary: preview.sentence, text: preview.text || null },
    limits: [
      'These are associations in your own posts, not proven causes: topic, timing and audience change from post to post.',
      'Posts made outside this platform are read from your connected Instagram and Facebook accounts (the last 90 days at first, then the last 30 days daily). A post whose like count Instagram hides cannot be compared, and metrics Meta does not give are left out.',
      'Pictures are read by a vision model, so what it records is its reading, not a measurement: it can misjudge a busy or unusual picture. For a carousel only the cover is looked at, and for a video only its still thumbnail.',
      'A pattern needs at least 3 posts, a 20% difference and then to be seen again in a later 30-day window before it steers anything.',
      `Every ${env.contentDna.exploreEvery}th piece deliberately steps outside the pattern so new ideas keep getting tested.`,
    ],
  };
};

const pickPlanned = (a) => Object.fromEntries(Object.entries(a || {}).filter(([k]) => !(DIMENSIONS[k] && DIMENSIONS[k].seen)));
const pickSeen = (a) => Object.fromEntries(Object.entries(a || {}).filter(([k]) => DIMENSIONS[k] && DIMENSIONS[k].seen));

const listPosts = async (organizationId, userId, { limit = 50 } = {}) => {
  await assertMembership(organizationId, userId);
  const rows = await PostPerformance.findAll({ where: { organizationId }, order: [['publishedAt', 'DESC']], limit: Math.min(100, Math.max(1, limit)) });
  const posts = rows.length ? await SocialPost.findAll({ where: { id: { [Op.in]: rows.map((r) => r.socialPostId) }, organizationId }, attributes: ['id', 'caption', 'mediaUrls'] }) : [];
  const by = new Map(posts.map((p) => [p.id, p]));
  return {
    posts: rows.map((r) => ({
      id: r.id, socialPostId: r.socialPostId, platform: r.platform, publishedAt: r.publishedAt, caption: (((by.get(r.socialPostId) || {}).caption) || r.caption || '').slice(0, 160), source: r.source, permalink: r.permalink,
      impressions: r.impressions, reach: r.reach, likes: r.likes, comments: r.comments, shares: r.shares, saves: r.saves, engagements: r.engagements, engagementRate: r.engagementRate, metricBasis: r.basis, basis: r.basis, basisLabel: basisLib.basisLabel(r.basis), rateLabel: basisLib.rateLabel(r.basis, { source: r.source }), rateDenominator: r.rateDenominator,
      attributes: r.attributes || {}, planned: pickPlanned(r.attributes), actual: r.visualStatus === 'read' ? { details: r.visual, tags: pickSeen(r.attributes), differences: vision.planVsActual(r.attributes || {}, r.visual) } : null, visualStatus: r.visualStatus, followedLearnings: !!(r.lineage && r.lineage.steered), verdict: r.verdict, metricsSyncedAt: r.metricsSyncedAt,
    })),
  };
};

module.exports = { refresh, importAndLearn, overview, listPosts, insights, history, vision, analyze, assess, guidance, recommendationsFrom, headlineFrom };
