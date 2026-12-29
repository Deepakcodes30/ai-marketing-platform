// Image quality gate. Each generated picture (a creative, or one carousel slide / cover) has versions; a new stored file is a new version, so any
// regeneration or revision automatically drops the earlier approval. Only 'passed', or a person's approval of THIS version of a needs_review / unjudged picture, may leave the app.
const crypto = require('crypto');
const { MediaAssetVersion, MediaAssetApproval, Creative, Carousel, User } = require('../models');
const AppError = require('../errors/AppError');
const { classify } = require('./qualityJudge/state');

const NEEDS_APPROVAL = ['needs_review', 'unjudged'];
const sha256 = (buffer) => crypto.createHash('sha256').update(buffer).digest('hex');
const slideKeyOf = (slide, i) => slide.id || `s${i + 1}`;

const creativeItem = (c) => ({
  assetType: 'creative', assetId: c.id, slideKey: '', label: `Creative #${c.id}`, imageUrl: c.imageUrl, quality: c.quality,
  productName: c.productName || null, productExpected: !!(c.productName || c.sourceProductId), hasReference: !!c.referenceImageUrls?.length, referenceUrl: c.referenceImageUrls?.[0] || null,
});
const carouselItems = (c, { skipCover = false } = {}) => [
  ...(!skipCover && c.coverImageUrl ? [{ assetType: 'carousel_slide', assetId: c.id, slideKey: 'cover', label: `Carousel #${c.id} cover`, imageUrl: c.coverImageUrl }] : []),
  ...(c.slides || []).map((s, i) => ({ assetType: 'carousel_slide', assetId: c.id, slideKey: slideKeyOf(s, i), label: `Carousel #${c.id} slide ${i + 2}`, imageUrl: s.imageUrl })).filter((x) => x.imageUrl),
];

// Items for a source. Unknown ids give []: the caller's own "not found" handling applies.
const itemsFor = async (organizationId, sourceType, sourceId, options) => {
  if (sourceType === 'creative') {
    const c = await Creative.findOne({ where: { id: sourceId, organizationId } });
    return c && c.imageUrl ? [creativeItem(c)] : [];
  }
  if (sourceType === 'carousel') {
    const c = await Carousel.findOne({ where: { id: sourceId, organizationId } });
    return c ? carouselItems(c, options) : [];
  }
  return [];
};

const keyOf = (organizationId, item) => ({ organizationId, assetType: item.assetType, assetId: item.assetId, slideKey: item.slideKey });
const latest = (organizationId, item) => MediaAssetVersion.findOne({ where: keyOf(organizationId, item), order: [['version', 'DESC']] });

// The version row for the picture as it is NOW. A picture never seen before is classified from its stored review (none = unjudged).
const currentVersion = async (organizationId, item, extra = {}) => {
  const last = await latest(organizationId, item);
  if (last && last.imageUrl === item.imageUrl) return last;
  const { state, reasons } = classify({ quality: item.quality, productExpected: item.productExpected, hasReference: item.hasReference });
  try {
    return await MediaAssetVersion.create({
      ...keyOf(organizationId, item), version: (last?.version || 0) + 1, imageUrl: item.imageUrl, qualityState: state, reasonCodes: reasons,
      findings: item.quality || null, reviewedAt: item.quality?.review?.status === 'ok' ? new Date() : null, ...extra,
    });
  } catch (err) {
    if (err.name !== 'SequelizeUniqueConstraintError') throw err;
    return latest(organizationId, item); // another request recorded it first
  }
};

// Called right after generation. Never throws: a missing row is rebuilt (as unjudged when nothing is stored) the first time it is needed.
const record = async (organizationId, item, buffer) => {
  try { await currentVersion(organizationId, item, buffer ? { contentSha256: sha256(buffer) } : {}); } catch (err) { console.error('[assetGate] could not record a version:', err.message); }
};

const activeApproval = async (row) => {
  const last = await MediaAssetApproval.findOne({ where: { organizationId: row.organizationId, versionId: row.id }, order: [['id', 'DESC']] });
  return last && last.action === 'approved' ? last : null;
};
const isEligible = async (row) => row.qualityState === 'passed' || (NEEDS_APPROVAL.includes(row.qualityState) && !!(await activeApproval(row)));

const view = async (item, row) => {
  const approval = await activeApproval(row);
  const user = approval ? await User.findByPk(approval.userId) : null;
  return {
    versionId: row.id, version: row.version, assetType: row.assetType, assetId: row.assetId, slideKey: row.slideKey, label: item.label, imageUrl: row.imageUrl,
    state: row.qualityState, reasons: row.reasonCodes || [], eligible: await isEligible(row),
    approval: approval ? { userId: approval.userId, userName: user?.name || user?.email || null, at: approval.createdAt } : null,
  };
};

const statesFor = async (organizationId, sourceType, sourceId) => {
  const out = [];
  for (const item of await itemsFor(organizationId, sourceType, sourceId)) out.push(await view(item, await currentVersion(organizationId, item)));
  return out;
};

const describe = (row, label) => ({ versionId: row.id, label, state: row.qualityState, reasons: row.reasonCodes || [] });
const blockedIn = async (organizationId, items) => {
  const blocked = [];
  for (const item of items) {
    const row = await currentVersion(organizationId, item);
    if (!(await isEligible(row))) blocked.push(describe(row, item.label));
  }
  return blocked;
};

const refusal = (blocked, suffix = '') => new AppError(
  `Blocked by the image quality check: ${blocked.map((b) => `${b.label} is ${b.state}`).join(', ')}. ${blocked.some((b) => b.state === 'failed' || b.state === 'changed') ? 'Regenerate or correct failed or changed images. ' : ''}${blocked.some((b) => NEEDS_APPROVAL.includes(b.state)) ? 'Images that need review can be approved in the app.' : ''}${suffix}`.trim(),
  422, 'ASSET_NOT_APPROVED', { blocked }
);

// sources: [{ sourceType: 'creative'|'carousel', sourceId, skipCover? }]
const assertEligible = async (organizationId, sources, { suffix } = {}) => {
  const items = [];
  for (const s of sources) items.push(...(await itemsFor(organizationId, s.sourceType, s.sourceId, { skipCover: s.skipCover })));
  const blocked = await blockedIn(organizationId, items);
  if (blocked.length) throw refusal(blocked, suffix);
};

const isSourceEligible = async (organizationId, sourceType, sourceId) => (await blockedIn(organizationId, await itemsFor(organizationId, sourceType, sourceId))).length === 0;

// Which generated asset a stored URL came from, for posts made before asset_refs existed.
const refFromUrl = async (organizationId, url) => {
  const creative = /\/creatives\/creative-(?:base-)?(\d+)-/.exec(url);
  if (creative) return { sourceType: 'creative', sourceId: Number(creative[1]) };
  const exact = await Creative.findOne({ where: { organizationId, imageUrl: url } });
  if (exact) return { sourceType: 'creative', sourceId: exact.id };
  const carousels = await Carousel.findAll({ where: { organizationId }, attributes: ['id', 'coverImageUrl', 'slides'] });
  const owner = carousels.find((c) => c.coverImageUrl === url || (c.slides || []).some((s) => s.imageUrl === url));
  return owner ? { sourceType: 'carousel', sourceId: owner.id } : null;
};

const assertPostEligible = async (organizationId, post) => {
  if (post.mediaType === 'video') return;
  const blocked = [];
  for (const url of post.mediaUrls || []) {
    const ref = (post.assetRefs || []).find((r) => r.urls.includes(url)) || (await refFromUrl(organizationId, url));
    const versionRow = await MediaAssetVersion.findOne({ where: { organizationId, imageUrl: url }, order: [['id', 'DESC']] });
    const items = ref ? await itemsFor(organizationId, ref.sourceType, ref.sourceId) : [];
    const item = items.find((x) => x.imageUrl === url);
    if (item) blocked.push(...(await blockedIn(organizationId, [item])));
    else if (items.length) blocked.push({ label: 'An image in this post', state: 'changed', reasons: ['image_changed_since_scheduled'] });
    else if (ref || /\/(creatives|carousels)\//.test(url)) {
      // the asset was deleted: what was recorded about this exact file still decides
      if (!versionRow || !(await isEligible(versionRow))) blocked.push({ label: 'An image in this post', state: versionRow?.qualityState || 'unjudged', reasons: ['asset_no_longer_exists'] });
    }
  }
  if (blocked.length) throw refusal(blocked);
};

// An upload that is byte-for-byte a failed generated picture is refused (an edited copy cannot be detected).
const assertUploadsAllowed = async (organizationId, files) => {
  for (const f of files || []) {
    if (await MediaAssetVersion.findOne({ where: { organizationId, contentSha256: sha256(f.buffer), qualityState: 'failed' } })) {
      throw new AppError('This file is a generated image that failed the quality check, so it cannot be published.', 422, 'ASSET_NOT_APPROVED');
    }
  }
};

module.exports = {
  NEEDS_APPROVAL, sha256, itemsFor, currentVersion, record, isEligible, activeApproval, statesFor, view, assertEligible, isSourceEligible, assertPostEligible, assertUploadsAllowed, creativeItem, carouselItems, refFromUrl,
};
