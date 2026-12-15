// Which of a business's finished assets may go into a paid ad, and which fit this campaign best.
//
// Order of work, always: (1) eligibility - plain rules, no AI. (2) ranking - plain arithmetic over what is known about each asset. (3) only then is the AI shown the
// eligible, ranked assets, described by what they say and show (hook, angle, product, quality, picture) rather than by the prompt that made them. Whatever the AI answers
// is checked against the eligible set again, so it can never pick an asset these rules had already kept out.
//
// Eligibility. There is no approval step: every finished picture, carousel or video the business has may be used in an ad. How good each one looks only decides the ORDER they
// are offered in (a higher quality score ranks first), never whether one is allowed. The only thing kept out is an asset that was never finished (it has no picture or video).
// A person's own pick of a specific asset is always respected.
const { CreativeAssetProfile, Creative, Carousel, Video, Product } = require('../models');
const profiles = require('./creativeAssetProfile.service');

const TYPES = profiles.TYPES;
const MODELS = { creative: Creative, carousel: Carousel, video: Video };
const clip = (v, n) => (v == null ? null : String(v).replace(/\s+/g, ' ').trim().slice(0, n) || null);

// ---- eligibility -------------------------------------------------------------------------------------------------------------------------------------------------
// -> { eligible, code, reason }. A profile only exists for an asset that was made, so what is judged here is not whether a person approved it (that is no longer a rule).
const decide = () => ({ eligible: true, code: 'usable', reason: 'Can be used in an ad.' });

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
  const allRows = await CreativeAssetProfile.findAll({ where: { organizationId, assetType: types }, order: [['assetCreatedAt', 'DESC'], ['id', 'DESC']], limit: 300 });
  // only a finished asset can go into an ad (one that failed to be made has no picture or video)
  const finished = new Set();
  for (const type of types) {
    const ids = allRows.filter((r) => r.assetType === type).map((r) => r.assetId);
    if (ids.length) (await MODELS[type].findAll({ where: { organizationId, id: ids, status: 'completed' }, attributes: ['id'] })).forEach((m) => finished.add(`${type}:${m.id}`));
  }
  const rows = allRows.filter((r) => finished.has(`${r.assetType}:${r.assetId}`));
  const product = options.productName ? await Product.findOne({ where: { organizationId, name: options.productName }, attributes: ['id', 'name'] }) : null;
  const names = await productNamesFor(organizationId, [...rows.map((r) => r.productId), product && product.id]);
  const rankOptions = { productId: product ? product.id : null, funnel: wantedFunnel(options.goalText), productNames: names };
  const entries = rows.map((r) => entryOf(r, { names, options, rankOptions }));
  const eligible = entries.filter((e) => e.eligible).sort((a, b) => b.score - a.score || b.assetId - a.assetId);
  const excluded = entries.filter((e) => !e.eligible);
  return { eligible, excluded, product: product ? { id: product.id, name: product.name } : null };
};

// One asset, for a person's explicit pick. Only an asset that was never finished is refused.
const assessOne = async (organizationId, assetType, assetId, options = {}) => {
  const Model = MODELS[assetType];
  const asset = Model ? await Model.findOne({ where: { id: assetId, organizationId } }) : null;
  if (!asset) return null;
  if (asset.status !== 'completed') return { entry: null, blocked: 'It was never finished, so it has no picture or video to use.', warning: null };
  const profile = (await profiles.refresh(assetType, asset)) || (await CreativeAssetProfile.findOne({ where: { organizationId, assetType, assetId } }));
  if (!profile) return { entry: null, blocked: null, warning: null };
  const names = await productNamesFor(organizationId, [profile.productId]);
  const entry = entryOf(profile, { names, options, rankOptions: { productNames: names } });
  return { entry, blocked: null, warning: null };
};

// ---- what the AI is shown ----------------------------------------------------------------------------------------------------------------------------------------
const kindLabel = (e) => (e.assetType === 'creative' ? `image, ${e.aspectRatio || 'unknown shape'}` : e.assetType === 'carousel' ? 'carousel, square cards' : `video, ${e.aspectRatio === '9:16' ? '9:16 vertical' : '1:1 square'}`);
const describeForAi = (e) => {
  const parts = [`- ${e.assetType} #${e.assetId} (${kindLabel(e)})`];
  if (e.hook) parts.push(`says: "${clip(e.hook, 140)}"`);
  if (e.angle) parts.push(`angle: ${clip(e.angle, 120)}`);
  if (e.productName) parts.push(`product: ${e.productName}`);
  if (e.funnelStage) parts.push(`stage: ${e.funnelStage}`);
  if (e.qualityScore != null) parts.push(`quality score: ${e.qualityScore.toFixed(1)}/10`);
  if (e.visualSummary) parts.push(`shows: ${clip(e.visualSummary, 160)}`);
  return parts.join(' | ');
};

// The record kept on a draft ad: which asset, who chose it, and why. `source` is 'ai' | 'person' | 'automatic'.
const selectionRecord = (entry, source, { aiReason = null } = {}) => ({
  source, chosenAt: new Date().toISOString(),
  qualityStatus: entry ? entry.qualityStatus : null, qualityScore: entry ? entry.qualityScore : null, approvalStatus: entry ? entry.approvalStatus : null,
  rank: entry ? entry.score : null, reasons: entry ? entry.why : [], aiReason: clip(aiReason, 300),
});

// The error for "no asset can be used": there is nothing finished to use yet.
const nothingEligibleMessage = (excluded, { placement } = {}) => {
  if (placement && placement !== 'AUTOMATIC' && excluded.some((e) => e.code === 'placement')) return `None of your assets fit the ${placement} placement. Make a vertical one, or switch the ad set to Automatic placements.`;
  return 'No finished creative assets found. Turn on "Generate new creatives for this campaign" to make some now, or make one in Creative Studio first.';
};

module.exports = { decide, fitsPlacement, wantedFunnel, rank, assess, assessOne, describeForAi, selectionRecord, nothingEligibleMessage };
