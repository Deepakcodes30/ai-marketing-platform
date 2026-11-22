// Which of a business's finished assets may go into a paid ad, and which fit this campaign best.
//
// Order of work, always: (1) eligibility - plain rules, no AI. (2) ranking - plain arithmetic over what is known about each asset. (3) only then is the AI shown the
// eligible, ranked assets, described by what they say and show (hook, angle, product, quality, picture) rather than by the prompt that made them. Whatever the AI answers
// is checked against the eligible set again, so it can never pick an asset these rules had already kept out.
//
// Eligibility. Approval is an override, not a chore:
//   - failed its quality check, or rejected by a person ......... never used
//   - passed its quality checks ................................. used automatically
//   - approved by a person ...................................... used (this is how "needs review" and "not checked" assets get in)
//   - needs review / not quality-checked, nobody has approved ... kept out, and the reason says so
// A person's decision belongs to the picture they looked at; regenerating or revising an asset clears it (creativeAssetProfile.service).
const env = require('../config/env');
const { CreativeAssetProfile, Creative, Carousel, Video, Product } = require('../models');
const AppError = require('../errors/AppError');
const profiles = require('./creativeAssetProfile.service');
const { assertMembership } = require('./organizationAccess.service');

const EDITOR_ROLES = ['owner', 'admin', 'editor'];
const TYPES = profiles.TYPES;
const MODELS = { creative: Creative, carousel: Carousel, video: Video };
const APPROVALS = ['approved', 'rejected', 'unreviewed'];
const clip = (v, n) => (v == null ? null : String(v).replace(/\s+/g, ' ').trim().slice(0, n) || null);

// ---- eligibility -------------------------------------------------------------------------------------------------------------------------------------------------
// -> { eligible, code, reason }.  `reason` is written for the person who will read it in the Library or in a campaign error.
const decide = (profile, { requireApproved = false } = {}) => {
  if (profile.approvalStatus === 'rejected') return { eligible: false, code: 'rejected', reason: 'You rejected this for ads.' };
  if (profile.qualityStatus === 'failed') return { eligible: false, code: 'failed', reason: 'It failed its quality check, so it cannot be used in ads until it is fixed or made again.' };
  if (profile.approvalStatus === 'approved') return { eligible: true, code: 'approved', reason: 'Approved by a person for ads.' };
  if (requireApproved) return { eligible: false, code: 'needs_approval', reason: 'This account only uses assets a person has approved. Approve it to use it in ads.' };
  if (profile.qualityStatus === 'passed') return { eligible: true, code: 'passed', reason: 'Passed its quality checks.' };
  if (profile.qualityStatus === 'needs_review') return { eligible: false, code: 'needs_review', reason: 'It needs your review before it is used in ads. Approve it if it is good to go.' };
  // never judged: only usable when the quality judge is switched off for the whole platform (nothing could have judged it)
  if (!env.quality.enabled) return { eligible: true, code: 'unchecked', reason: 'Quality checks are switched off, so this asset was not checked.' };
  return { eligible: false, code: 'unjudged', reason: 'It has not been quality-checked. Approve it if you have looked at it and it is good to go.' };
};

// the placement words a profile carries -> does this Meta placement setting accept it? (AUTOMATIC accepts anything; Reels needs a vertical video; Stories a vertical video or image)
const fitsPlacement = (profile, placement) => {
  if (!placement || placement === 'AUTOMATIC') return { fits: true };
  const vertical = profile.aspectRatio === '9:16';
  if (placement === 'REELS') return vertical && profile.assetType === 'video' ? { fits: true } : { fits: false, reason: 'Reels needs a vertical (9:16) video.' };
  if (placement === 'STORY') return vertical && profile.assetType !== 'carousel' ? { fits: true } : { fits: false, reason: 'Stories needs a vertical (9:16) video or image; carousels are not supported there.' };
  return { fits: true };
};

// ---- ranking -----------------------------------------------------------------------------------------------------------------------------------------------------
const CONVERSION_WORDS = /\b(sale|sell|buy|purchase|order|discount|offer|launch|promo|coupon|deal|book|sign ?up|subscribe|trial|lead|checkout)\b/i;
const AWARENESS_WORDS = /\b(awareness|brand|reach|introduce|new here|educate|follow|grow audience)\b/i;
const wantedFunnel = (goalText) => (!goalText ? null : CONVERSION_WORDS.test(goalText) ? 'conversion' : AWARENESS_WORDS.test(goalText) ? 'awareness' : null);

// -> { score, why[] }. Higher is better. The reasons are what the person is shown for the choice, in order of weight.
const rank = (profile, { productId, funnel, now = Date.now(), productNames = {} } = {}) => {
  let score = 0;
  const why = [];
  if (productId) {
    if (profile.productId === productId) { score += 30; why.push(`Made for ${productNames[productId] || 'this product'}.`); }
    else if (profile.productId) { score -= 25; why.push(`Is about a different product (${productNames[profile.productId] || 'another product'}).`); }
  }
  if (funnel && profile.funnelStage) {
    if (profile.funnelStage === funnel) { score += 15; why.push(`Suits a ${funnel} goal.`); }
    else if ((funnel === 'conversion' && profile.funnelStage === 'awareness') || (funnel === 'awareness' && profile.funnelStage === 'conversion')) score -= 5;
  }
  const q = profile.qualityScore == null ? null : Number(profile.qualityScore);
  if (q != null && Number.isFinite(q)) { score += Math.round(q * 3); why.push(`Quality score ${q.toFixed(1)}/10.`); }
  else if (profile.qualityStatus === 'passed') { score += 15; why.push('Passed its quality checks.'); }
  if (profile.approvalStatus === 'approved') { score += 15; why.push('Approved by a person.'); }
  const created = profile.assetCreatedAt ? new Date(profile.assetCreatedAt).getTime() : null;
  if (created) {
    const days = (now - created) / 86400000;
    if (days <= 30) score += Math.round(5 * (1 - Math.max(0, days) / 30));
  }
  return { score, why };
};

// ---- entries -----------------------------------------------------------------------------------------------------------------------------------------------------
const productNamesFor = async (organizationId, ids) => {
  const unique = [...new Set(ids.filter(Boolean))];
  if (!unique.length) return {};
  const rows = await Product.findAll({ where: { organizationId, id: unique }, attributes: ['id', 'name'] });
  return Object.fromEntries(rows.map((p) => [p.id, p.name]));
};

const entryOf = (profile, { names, options, rankOptions }) => {
  const p = profile.toJSON ? profile.toJSON() : profile;
  const decision = decide(p, options);
  const place = fitsPlacement(p, options.placement);
  const ranked = rank(p, rankOptions);
  return {
    assetType: p.assetType, assetId: p.assetId, aspectRatio: p.aspectRatio, hook: p.hook, angle: p.angle, funnelStage: p.funnelStage,
    productId: p.productId, productName: p.productId ? names[p.productId] || null : null, visualSummary: p.visualSummary,
    qualityStatus: p.qualityStatus, qualityScore: p.qualityScore == null ? null : Number(p.qualityScore), approvalStatus: p.approvalStatus,
    eligible: decision.eligible && place.fits, code: decision.eligible && !place.fits ? 'placement' : decision.code,
    reason: decision.eligible && !place.fits ? place.reason : decision.reason,
    score: ranked.score, why: ranked.why,
  };
};

// Every profiled asset of the business, judged for this campaign.
//   options: { placement, productName, goalText, requireApproved, assetTypes }
// -> { eligible: [entry...] best first, excluded: [entry...], product }
const assess = async (organizationId, options = {}) => {
  await profiles.ensureProfiles(organizationId);
  const types = (options.assetTypes || TYPES).filter((t) => TYPES.includes(t));
  const rows = await CreativeAssetProfile.findAll({ where: { organizationId, assetType: types }, order: [['assetCreatedAt', 'DESC'], ['id', 'DESC']], limit: 300 });
  const product = options.productName ? await Product.findOne({ where: { organizationId, name: options.productName }, attributes: ['id', 'name'] }) : null;
  const names = await productNamesFor(organizationId, [...rows.map((r) => r.productId), product && product.id]);
  const rankOptions = { productId: product ? product.id : null, funnel: wantedFunnel(options.goalText), productNames: names };
  const entries = rows.map((r) => entryOf(r, { names, options, rankOptions }));
  const eligible = entries.filter((e) => e.eligible).sort((a, b) => b.score - a.score || b.assetId - a.assetId);
  const excluded = entries.filter((e) => !e.eligible);
  return { eligible, excluded, product: product ? { id: product.id, name: product.name } : null };
};

// One asset, for a person's explicit pick. A person choosing an asset by hand is a decision in itself, so "needs review" and "not checked" are allowed through with a
// warning; a failed or rejected asset is not.
const assessOne = async (organizationId, assetType, assetId, options = {}) => {
  const Model = MODELS[assetType];
  const asset = Model ? await Model.findOne({ where: { id: assetId, organizationId } }) : null;
  if (!asset) return null;
  const profile = (await profiles.refresh(assetType, asset)) || (await CreativeAssetProfile.findOne({ where: { organizationId, assetType, assetId } }));
  if (!profile) return { entry: null, blocked: null, warning: null };
  const names = await productNamesFor(organizationId, [profile.productId]);
  const entry = entryOf(profile, { names, options, rankOptions: { productNames: names } });
  const blocked = entry.code === 'rejected' || entry.code === 'failed' ? entry.reason : null;
  const warning = !blocked && !entry.eligible && entry.code !== 'placement' ? entry.reason : null;
  return { entry, blocked, warning };
};

// ---- what the AI is shown ----------------------------------------------------------------------------------------------------------------------------------------
const kindLabel = (e) => (e.assetType === 'creative' ? `image, ${e.aspectRatio || 'unknown shape'}` : e.assetType === 'carousel' ? 'carousel, square cards' : `video, ${e.aspectRatio === '9:16' ? '9:16 vertical' : '1:1 square'}`);
const describeForAi = (e) => {
  const parts = [`- ${e.assetType} #${e.assetId} (${kindLabel(e)})`];
  if (e.hook) parts.push(`says: "${clip(e.hook, 140)}"`);
  if (e.angle) parts.push(`angle: ${clip(e.angle, 120)}`);
  if (e.productName) parts.push(`product: ${e.productName}`);
  if (e.funnelStage) parts.push(`stage: ${e.funnelStage}`);
  parts.push(`quality: ${e.qualityStatus}${e.qualityScore != null ? ` ${e.qualityScore.toFixed(1)}/10` : ''}${e.approvalStatus === 'approved' ? ', approved by a person' : ''}`);
  if (e.visualSummary) parts.push(`shows: ${clip(e.visualSummary, 160)}`);
  return parts.join(' | ');
};

// The record kept on a draft ad: which asset, who chose it, and why. `source` is 'ai' | 'person' | 'automatic'.
const selectionRecord = (entry, source, { aiReason = null } = {}) => ({
  source, chosenAt: new Date().toISOString(),
  qualityStatus: entry ? entry.qualityStatus : null, qualityScore: entry ? entry.qualityScore : null, approvalStatus: entry ? entry.approvalStatus : null,
  rank: entry ? entry.score : null, reasons: entry ? entry.why : [], aiReason: clip(aiReason, 300),
});

// The error for "no asset can be used": says how many were kept out and why, so the person knows what to do.
const nothingEligibleMessage = (excluded, { placement } = {}) => {
  if (!excluded.length) return 'No completed creative assets found. Generate one in Creative Studio first, or pass generateFreshCreatives with a real product to have this generate new ones as part of building the campaign.';
  const counts = {};
  for (const e of excluded) counts[e.code] = (counts[e.code] || 0) + 1;
  const bits = [];
  const review = (counts.needs_review || 0) + (counts.unjudged || 0) + (counts.needs_approval || 0);
  if (review) bits.push(`${review} need${review === 1 ? 's' : ''} your approval`);
  if (counts.failed) bits.push(`${counts.failed} failed the quality check`);
  if (counts.rejected) bits.push(`${counts.rejected} ${counts.rejected === 1 ? 'was' : 'were'} rejected`);
  if (counts.placement) bits.push(`${counts.placement} do${counts.placement === 1 ? 'es' : ''} not fit ${placement || 'this placement'}`);
  const fix = review ? ' Open the Library and approve the ones you are happy with, or make new ones.' : ' Make a new one in Creative Studio.';
  return `None of your ${excluded.length} asset${excluded.length === 1 ? '' : 's'} can be used in an ad right now: ${bits.join(', ')}.${fix}`;
};

// ---- a person's decision -----------------------------------------------------------------------------------------------------------------------------------------
const setApproval = async (organizationId, userId, assetType, assetId, status) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  if (!MODELS[assetType]) throw new AppError('Unknown asset type.', 400, 'VALIDATION_ERROR');
  if (!APPROVALS.includes(status)) throw new AppError('Choose approved, rejected or unreviewed.', 400, 'VALIDATION_ERROR');
  const asset = await MODELS[assetType].findOne({ where: { id: assetId, organizationId } });
  if (!asset) throw new AppError('Asset not found.', 404, 'NOT_FOUND');
  if (asset.status !== 'completed' && asset.status !== 'failed') throw new AppError('This asset is still being made.', 400, 'VALIDATION_ERROR');
  let profile = await CreativeAssetProfile.findOne({ where: { organizationId, assetType, assetId } });
  if (!profile) profile = await profiles.refresh(assetType, asset);
  if (!profile) throw new AppError('This asset could not be profiled yet. Try again in a moment.', 409, 'CONFLICT');
  if (status === 'approved' && profile.qualityStatus === 'failed') {
    throw new AppError('This asset failed its quality check, so it cannot be approved for ads. Fix it or make a new one first.', 400, 'VALIDATION_ERROR');
  }
  await profile.update({ approvalStatus: status, decidedByUserId: status === 'unreviewed' ? null : userId, decidedAt: status === 'unreviewed' ? null : new Date() });
  // Creative Studio's own "reviewed" mark follows the decision (an approval is a review; anything else is not)
  if (assetType === 'creative') await asset.update({ reviewed: status === 'approved' });
  const fresh = await CreativeAssetProfile.findOne({ where: { organizationId, assetType, assetId } });
  return statusOf(fresh);
};

const statusOf = (profile) => {
  const d = decide(profile);
  return { assetType: profile.assetType, assetId: profile.assetId, approvalStatus: profile.approvalStatus, qualityStatus: profile.qualityStatus, eligible: d.eligible, code: d.code, reason: d.reason, decidedAt: profile.decidedAt };
};

// Every asset's standing for ads, for the Library. Builds profiles for older assets first (bounded).
const listStatuses = async (organizationId, userId, { assetType } = {}) => {
  await assertMembership(organizationId, userId);
  await profiles.ensureProfiles(organizationId, { limit: 100 });
  const rows = await CreativeAssetProfile.findAll({ where: { organizationId, ...(assetType ? { assetType } : {}) }, order: [['assetCreatedAt', 'DESC'], ['id', 'DESC']], limit: 300 });
  return rows.map(statusOf);
};

module.exports = { decide, fitsPlacement, wantedFunnel, rank, assess, assessOne, describeForAi, selectionRecord, nothingEligibleMessage, setApproval, listStatuses, APPROVALS };
