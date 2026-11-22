// One structured profile per generated asset (a creative image, a carousel or a video). Picking assets for a paid campaign from a one-line label ("Summer sale
// banner") cannot tell the right product from the wrong one, a weak picture from a strong one, or a square from a story. The profile holds what an automatic
// choice needs: what the asset is about, who it is for, what it is meant to do, where it fits, and whether it passed its quality checks.
//
// Profiles are kept up to date by model hooks (see models/index.js), so every path that completes, regenerates, revises or fails an asset refreshes its profile.
// Older assets get one on demand (`ensureProfiles`). Nothing here calls an AI model: a profile only gathers what is already known about the asset.
const { Op } = require('sequelize');
const { CreativeAssetProfile, Creative, Carousel, Video, Script, CreativeBrief, ContentOpportunity, Product, QualityEvaluation } = require('../models');

const TYPES = ['creative', 'carousel', 'video'];
const SUBJECT = { creative: 'creative', carousel: 'carousel', video: 'video' };

// Which placements a picture of this shape suits. Words, not platform ids: ad building maps them to the platform's own placements.
const placementsFor = (aspectRatio) => {
  const r = String(aspectRatio || '').replace(/\s/g, '');
  if (r === '9:16') return ['story', 'reel'];
  if (r === '4:5') return ['feed', 'story_crop'];
  if (r === '1:1') return ['feed', 'carousel_card', 'display'];
  if (r === '16:9' || r === '1.91:1') return ['link_ad', 'display', 'video_landscape'];
  return aspectRatio ? ['feed'] : [];
};

// Content type -> where in the buying journey the piece does its work.
const FUNNEL = {
  educational: 'awareness', myth_busting: 'awareness', how_to: 'awareness', storytelling: 'awareness', behind_the_scenes: 'awareness',
  comparison: 'consideration', problem_solution: 'consideration', social_proof: 'consideration',
  product_showcase: 'conversion', offer_promotion: 'conversion',
};
const funnelOf = (opportunity, product) => (opportunity ? FUNNEL[opportunity.contentType] || null : product ? 'consideration' : null);

const statusFromEvaluation = (e) => {
  if (!e) return 'unjudged';
  if (e.verdict === 'reject') return 'failed';
  return e.metrics && e.metrics.passed === false ? 'needs_review' : e.metrics && e.metrics.passed === true ? 'passed' : e.verdict === 'accept' ? 'passed' : 'needs_review';
};
// the weakest of several statuses decides: one failing part fails the asset
const RANK = { failed: 0, needs_review: 1, unjudged: 2, passed: 3 };
const worst = (...statuses) => statuses.filter(Boolean).sort((a, b) => RANK[a] - RANK[b])[0] || 'unjudged';

const latestEvaluation = (organizationId, subjectType, subjectId, kind) =>
  QualityEvaluation.findOne({ where: { organizationId, subjectType, subjectId, kind }, order: [['createdAt', 'DESC'], ['id', 'DESC']] });
const metricScore = (evaluation, key) => {
  const m = evaluation && evaluation.metrics && evaluation.metrics.metrics && evaluation.metrics.metrics[key];
  return m && typeof m.score === 'number' ? { score: m.score, fix: m.fix || null } : null;
};
const productByName = async (organizationId, name) => (name ? Product.findOne({ where: { organizationId, name }, attributes: ['id', 'name'] }) : null);
const opportunityById = async (organizationId, id) => (id ? ContentOpportunity.findOne({ where: { id, organizationId } }) : null);
const clip = (v, n) => (v == null ? null : String(v).replace(/\s+/g, ' ').trim().slice(0, n) || null);

// -> the profile fields for one asset (not saved)
const buildFor = async (type, asset) => {
  const organizationId = asset.organizationId;
  let base = { assetType: type, assetId: asset.id, organizationId, assetCreatedAt: asset.createdAt || null };

  if (type === 'creative') {
    const brief = asset.creativeBriefId ? await CreativeBrief.findOne({ where: { id: asset.creativeBriefId, organizationId } }) : null;
    const opportunity = await opportunityById(organizationId, brief && brief.opportunityId);
    const product = asset.sourceProductId ? { id: asset.sourceProductId } : await productByName(organizationId, asset.productName);
    const evaluation = await latestEvaluation(organizationId, 'creative', asset.id, 'creative');
    const accuracy = metricScore(evaluation, 'product_accuracy');
    const brand = metricScore(evaluation, 'brand_consistency');
    const status = asset.status === 'failed' ? 'failed' : statusFromEvaluation(evaluation);
    base = {
      ...base,
      productId: product ? product.id : null, pillarName: clip(asset.pillarName, 100), opportunityId: opportunity ? opportunity.id : null,
      objective: clip(opportunity && opportunity.businessObjective, 300), funnelStage: funnelOf(opportunity, product),
      hook: clip((asset.overlay && asset.overlay.headline) || (brief && brief.hook), 500), angle: clip(opportunity && opportunity.angle, 500),
      aspectRatio: asset.aspectRatio || null, placements: placementsFor(asset.aspectRatio),
      visualSummary: clip(brief ? `${brief.concept}${brief.visualDirection && brief.visualDirection.scene ? ` Scene: ${brief.visualDirection.scene}` : ''}` : asset.prompt, 600),
      brief: brief ? { id: brief.id, concept: clip(brief.concept, 400), storyArc: clip(brief.storyArc, 300), subline: brief.subline || null } : { prompt: clip(asset.prompt, 600) },
      brandCompliance: brand, productAccuracy: accuracy,
      qualityScore: evaluation ? evaluation.overall : null, qualityStatus: status,
      qualityNotes: evaluation && evaluation.metrics ? { weakest: evaluation.metrics.weakest || [], verdict: evaluation.verdict } : null,
      approvalStatus: asset.reviewed ? 'approved' : 'unreviewed',
    };
  } else if (type === 'carousel') {
    const opportunity = await opportunityById(organizationId, asset.opportunityId);
    const product = asset.sourceProductId ? { id: asset.sourceProductId } : null;
    const visual = await latestEvaluation(organizationId, 'carousel', asset.id, 'creative');
    const text = await latestEvaluation(organizationId, 'carousel', asset.id, 'content');
    const claimsBlocked = asset.plan && asset.plan.claims && asset.plan.claims.blocked ? asset.plan.claims.blocked : [];
    const judged = visual || text;
    // an unverified claim means a person must look before it is used in an ad; the carousel itself is not blocked
    const base0 = asset.status === 'failed' ? 'failed' : judged ? worst(visual ? statusFromEvaluation(visual) : null, text ? statusFromEvaluation(text) : null) : 'unjudged';
    const status = claimsBlocked.length ? worst(base0, 'needs_review') : base0;
    const scores = [visual, text].filter(Boolean).map((e) => Number(e.overall)).filter(Number.isFinite);
    base = {
      ...base,
      productId: product ? product.id : null, pillarName: clip(asset.pillarName, 100), opportunityId: opportunity ? opportunity.id : null,
      objective: clip(opportunity && opportunity.businessObjective, 300), funnelStage: funnelOf(opportunity, product),
      hook: clip(asset.coverHeadline, 500), angle: clip((opportunity && opportunity.angle) || (asset.plan && asset.plan.concept), 500),
      aspectRatio: '1:1', placements: placementsFor('1:1'),
      visualSummary: clip(asset.plan && (asset.plan.concept || asset.plan.visualTheme), 600),
      brief: { archetype: asset.archetype || null, slides: Array.isArray(asset.slides) ? asset.slides.length + 1 : null, engineVersion: asset.engineVersion },
      brandCompliance: metricScore(visual, 'brand_consistency'), productAccuracy: metricScore(visual, 'product_accuracy'),
      qualityScore: scores.length ? Math.min(...scores) : null, qualityStatus: status,
      qualityNotes: { visual: visual ? { verdict: visual.verdict, weakest: visual.metrics && visual.metrics.weakest } : null, copy: text ? { verdict: text.verdict, weakest: text.metrics && text.metrics.weakest } : null, claimsBlocked: claimsBlocked.map((c) => c.text).slice(0, 5) },
      approvalStatus: 'unreviewed',
    };
  } else if (type === 'video') {
    const script = asset.scriptId ? await Script.findOne({ where: { id: asset.scriptId, organizationId } }) : null;
    const opportunity = await opportunityById(organizationId, asset.opportunityId || (script && script.opportunityId));
    const status = asset.status === 'failed' ? 'failed' : asset.qualityStatus || 'unjudged';
    base = {
      ...base,
      productId: asset.productId || null, pillarName: clip(script && script.pillarName, 100), opportunityId: opportunity ? opportunity.id : null,
      objective: clip(opportunity && opportunity.businessObjective, 300), funnelStage: funnelOf(opportunity, asset.productId ? { id: asset.productId } : null),
      hook: clip(script && script.hook, 500), angle: clip(opportunity && opportunity.angle, 500),
      aspectRatio: asset.generationMethod === 'ai_reel' ? '9:16' : '1:1',
      placements: (asset.generationMethod === 'ai_reel' ? placementsFor('9:16') : placementsFor('1:1').filter((p) => p !== 'carousel_card')).concat(['video_feed']),
      visualSummary: clip(Array.isArray(asset.scenes) ? asset.scenes.map((s) => s.visual).filter(Boolean).slice(0, 6).join(' / ') : null, 600),
      brief: { scriptId: asset.scriptId || null, scenes: Array.isArray(asset.scenes) ? asset.scenes.length : null, hasVoiceover: !!asset.hasVoiceover, method: asset.generationMethod },
      brandCompliance: null, productAccuracy: null,
      qualityScore: asset.quality && asset.quality.overall != null ? asset.quality.overall : null, qualityStatus: status,
      qualityNotes: asset.quality ? { reasons: asset.quality.reasons || [], notChecked: asset.quality.notChecked || [] } : null,
      approvalStatus: 'unreviewed',
    };
  }
  return base;
};

// The thing a person looked at, as an address: a new one means new content.
const versionOf = (type, asset) => String((type === 'creative' ? asset.imageUrl : type === 'carousel' ? asset.coverImageUrl : asset.videoUrl) || '').slice(0, 500) || null;

const assetModel = { creative: Creative, carousel: Carousel, video: Video };

// Creates or refreshes the profile for one asset. Never throws into the caller: a failure to profile must not fail the asset it describes.
const refresh = async (type, asset) => {
  try {
    if (!TYPES.includes(type) || !asset) return null;
    // an asset still being made has nothing to profile yet
    if (asset.status === 'pending') return null;
    const fields = await buildFor(type, asset);
    fields.assetVersion = versionOf(type, asset);
    const existing = await CreativeAssetProfile.findOne({ where: { organizationId: fields.organizationId, assetType: type, assetId: asset.id } });
    // performance is written elsewhere (ad reporting) and is never overwritten by a refresh
    if (existing) {
      // A person's decision belongs to the picture they looked at: kept while it is the same picture, dropped when the asset was regenerated or revised.
      // (Assets profiled before versions existed have none recorded; their decision is kept and the version is learned now.)
      const sameAsset = !existing.assetVersion || existing.assetVersion === fields.assetVersion;
      if (sameAsset) {
        fields.approvalStatus = existing.approvalStatus === 'unreviewed' ? fields.approvalStatus : existing.approvalStatus;
        fields.decidedByUserId = existing.decidedByUserId;
        fields.decidedAt = existing.decidedAt;
      } else {
        fields.decidedByUserId = null;
        fields.decidedAt = null;
      }
      await existing.update(fields);
      return existing;
    }
    try { return await CreativeAssetProfile.create(fields); } catch (err) { if (err.name === 'SequelizeUniqueConstraintError') return null; throw err; }
  } catch (err) {
    console.error(JSON.stringify({ event: 'asset_profile_failed', type, errorType: err && err.name }));
    return null;
  }
};

const remove = async (type, asset) => {
  try { await CreativeAssetProfile.destroy({ where: { organizationId: asset.organizationId, assetType: type, assetId: asset.id } }); } catch (err) { /* nothing to clean */ }
};

// Profiles for the newest completed assets that do not have one yet (assets made before profiles existed). Bounded: it never scans a whole history.
const ensureProfiles = async (organizationId, { limit = 40 } = {}) => {
  let made = 0;
  for (const type of TYPES) {
    const Model = assetModel[type];
    const have = (await CreativeAssetProfile.findAll({ where: { organizationId, assetType: type }, attributes: ['assetId'] })).map((p) => p.assetId);
    const missing = await Model.findAll({ where: { organizationId, status: 'completed', ...(have.length ? { id: { [Op.notIn]: have } } : {}) }, order: [['createdAt', 'DESC']], limit });
    for (const asset of missing) { if (await refresh(type, asset)) made += 1; }
  }
  return made;
};

const list = async (organizationId, { assetType, qualityStatus, productId, limit = 100 } = {}) => {
  const where = { organizationId };
  if (assetType) where.assetType = assetType;
  if (qualityStatus) where.qualityStatus = qualityStatus;
  if (productId) where.productId = productId;
  return CreativeAssetProfile.findAll({ where, order: [['assetCreatedAt', 'DESC'], ['id', 'DESC']], limit: Math.min(300, Math.max(1, Number(limit) || 100)) });
};

module.exports = { TYPES, placementsFor, funnelOf, statusFromEvaluation, worst, buildFor, refresh, remove, ensureProfiles, list };
