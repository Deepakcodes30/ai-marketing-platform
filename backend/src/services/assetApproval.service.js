const axios = require('axios');
const { Op } = require('sequelize');
const { MediaAssetVersion, MediaAssetApproval, BrandProfile, SocialPost } = require('../models');
const AppError = require('../errors/AppError');
const { assertMembership } = require('./organizationAccess.service');
const { MISSED_WHILE_SUSPENDED } = require('./accountStatus.service');
const gate = require('./assetGate.service');
const referencePhotos = require('./referencePhotos.service');
const { classify } = require('./qualityJudge/state');
const { reviewPicture } = require('./socialPost/review');
const ai = require('./ai');
const env = require('../config/env');

const EDITORS = ['owner', 'admin', 'editor'];

// The version must still be the current picture: approving or re-reviewing an outdated one is refused.
const loadCurrent = async (organizationId, versionId) => {
  const row = await MediaAssetVersion.findOne({ where: { id: versionId, organizationId } });
  if (!row) throw new AppError('Image version not found.', 404, 'NOT_FOUND');
  const sourceType = row.assetType === 'creative' ? 'creative' : 'carousel';
  const item = (await gate.itemsFor(organizationId, sourceType, row.assetId)).find((x) => x.slideKey === row.slideKey);
  if (!item || (await gate.currentVersion(organizationId, item)).id !== row.id) {
    throw new AppError('This image has changed or been removed since you looked at it. Refresh and review the current version.', 409, 'ASSET_VERSION_OUTDATED');
  }
  return { row, item };
};

const log = (row, userId, action) => MediaAssetApproval.create({
  organizationId: row.organizationId, versionId: row.id, assetType: row.assetType, assetId: row.assetId, slideKey: row.slideKey, version: row.version,
  userId, action, qualityState: row.qualityState, findings: { reasons: row.reasonCodes, review: row.findings?.review || null },
});

const list = async (organizationId, userId, sourceType, sourceId) => {
  await assertMembership(organizationId, userId);
  return gate.statesFor(organizationId, sourceType, sourceId);
};

const approve = async (organizationId, userId, versionId) => {
  await assertMembership(organizationId, userId, EDITORS);
  const { row, item } = await loadCurrent(organizationId, versionId);
  if (row.qualityState === 'failed') throw new AppError('This image failed the quality check and cannot be approved. Regenerate or correct it.', 422, 'ASSET_FAILED');
  if (row.qualityState === 'passed') throw new AppError('This image passed the automated check and needs no approval.', 400, 'VALIDATION_ERROR');
  if (!(await gate.activeApproval(row))) await log(row, userId, 'approved');
  return gate.view(item, row);
};

const withdraw = async (organizationId, userId, versionId) => {
  await assertMembership(organizationId, userId, EDITORS);
  const { row, item } = await loadCurrent(organizationId, versionId);
  if (await gate.activeApproval(row)) await log(row, userId, 'withdrawn');
  return gate.view(item, row);
};

const history = async (organizationId, userId, versionId) => {
  await assertMembership(organizationId, userId);
  return MediaAssetApproval.findAll({ where: { organizationId, versionId }, order: [['id', 'ASC']] });
};

const fetchImage = async (url) => Buffer.from((await axios.get(url, { responseType: 'arraybuffer', timeout: 10000 })).data);

// Only for a picture that never got a completed review. Free of credits; the route is rate limited.
const retryReview = async (organizationId, userId, versionId) => {
  await assertMembership(organizationId, userId, EDITORS);
  const { row, item } = await loadCurrent(organizationId, versionId);
  if (row.qualityState !== 'unjudged') throw new AppError('This image already has a completed review.', 400, 'VALIDATION_ERROR');
  if (!env.socialPost.visionReview) throw new AppError('Automated review is switched off on this server.', 409, 'REVIEW_DISABLED');

  let review;
  let buffer;
  try {
    buffer = await fetchImage(row.imageUrl);
  } catch (err) {
    throw new AppError('The image file could not be read, so it was not reviewed.', 502, 'IMAGE_FETCH_ERROR');
  }
  let reference = null;
  if (item.referenceUrl) { try { reference = { buffer: (await referencePhotos.read(organizationId, item.referenceUrl))?.buffer || await fetchImage(item.referenceUrl) }; } catch (err) { /* judged without it: stays needs_review at best */ } }
  const profile = await BrandProfile.findOne({ where: { organizationId } });
  const designed = row.assetType === 'carousel_slide';
  review = await reviewPicture({
    ai, picture: buffer, reference,
    spec: { designed, productName: item.productName || null, brand: { colors: profile?.colors || [], visualStyle: profile?.visualStyle || '' } },
  });
  const quality = { ...(row.findings || {}), review };
  delete quality.judge;
  delete quality.passed;
  delete quality.issues;
  const { state, reasons } = classify({ quality, productExpected: item.productExpected, hasReference: !!reference });
  await row.update({ qualityState: state, reasonCodes: reasons, findings: quality, reviewedAt: review.status === 'ok' ? new Date() : null, contentSha256: gate.sha256(buffer) });
  return gate.view(item, row);
};

module.exports = { list, approve, withdraw, history, retryReview };

// Posts the gate is holding, and scheduled posts it WOULD hold at their time, so they can be dealt with before then. Read only: nothing is moved here.
const heldPosts = async (organizationId, userId) => {
  await assertMembership(organizationId, userId);
  const posts = await SocialPost.findAll({
    where: { organizationId, [Op.or]: [{ status: 'scheduled' }, { status: 'draft', holdReason: { [Op.ne]: null } }] },
    order: [['scheduledAt', 'ASC'], ['id', 'ASC']],
  });
  const out = [];
  for (const post of posts) {
    let blocked = [];
    try { await gate.assertPostEligible(organizationId, post); } catch (err) {
      if (err.code !== 'ASSET_NOT_APPROVED') throw err;
      blocked = err.details.blocked;
    }
    if (!blocked.length && (!post.holdReason || post.holdReason === MISSED_WHILE_SUSPENDED)) continue; // nothing wrong with its pictures
    const sources = new Map();
    for (const url of post.mediaUrls || []) {
      const ref = (post.assetRefs || []).find((r) => r.urls.includes(url)) || (await gate.refFromUrl(organizationId, url));
      if (ref) sources.set(`${ref.sourceType}:${ref.sourceId}`, { sourceType: ref.sourceType, sourceId: ref.sourceId });
    }
    out.push({
      postId: post.id, platform: post.platform, caption: (post.caption || '').slice(0, 140), status: post.status, scheduledAt: post.scheduledAt,
      holdReason: post.holdReason, blocked, sources: [...sources.values()],
    });
  }
  return out;
};

module.exports.heldPosts = heldPosts;
