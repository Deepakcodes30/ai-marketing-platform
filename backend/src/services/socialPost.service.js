const { logHttpError } = require('../utils/httpErrorLog.util');
const { Op } = require('sequelize');
const axios = require('axios');
const { SocialPost, SocialAccount, CalendarEntry, ContentBatchItem, Creative, Carousel, Video, Caption } = require('../models');
const { isMetaRevokedTokenError } = require('../utils/metaErrors.util');
const platforms = require('./social/platforms');
const { isOutcomeUnknown } = require('./social/publishOutcome');
const { randomFilenameToken } = require('../utils/randomFilename.util');
const { assertMembership } = require('./organizationAccess.service');
const { runIdempotent } = require('./idempotency.service');
const { decrypt } = require('../utils/tokenEncryption.util');
const { isVideoMimeType, storedExtension } = require('../middlewares/upload.middleware');
const storage = require('./storage');
const env = require('../config/env');
const { statusAfterEdit, sameWords, captionBlock } = require('./contentPipeline.service');
const AppError = require('../errors/AppError');
const assetGate = require('./assetGate.service');

const EDITOR_ROLES = ['owner', 'admin', 'editor'];

// Pulls media from an EXISTING AI-generated Creative/Carousel/Video instead
// of requiring a fresh upload - closes the loop where Creative Studio
// generates real content that previously had no path into the Scheduler
// except downloading and re-uploading the same files.
const resolveMediaFromSource = async (organizationId, sourceType, sourceId) => {
  if (sourceType === 'creative') {
    const creative = await Creative.findOne({ where: { id: sourceId, organizationId } });
    if (!creative) throw new AppError('Creative not found.', 404, 'NOT_FOUND');
    if (creative.status !== 'completed' || !creative.imageUrl) {
      throw new AppError('This creative has no completed image yet.', 400, 'VALIDATION_ERROR');
    }
    return { mediaUrls: [creative.imageUrl], mediaType: 'image' };
  }

  if (sourceType === 'carousel') {
    const carousel = await Carousel.findOne({ where: { id: sourceId, organizationId } });
    if (!carousel) throw new AppError('Carousel not found.', 404, 'NOT_FOUND');
    if (carousel.status !== 'completed' || !carousel.coverImageUrl) {
      throw new AppError('This carousel has no completed slides yet.', 400, 'VALIDATION_ERROR');
    }
    const urls = [carousel.coverImageUrl, ...(carousel.slides || []).map((s) => s.imageUrl)].filter(Boolean);
    return { mediaUrls: urls, mediaType: 'image' };
  }

  if (sourceType === 'video') {
    const video = await Video.findOne({ where: { id: sourceId, organizationId } });
    if (!video) throw new AppError('Video not found.', 404, 'NOT_FOUND');
    if (video.status !== 'completed' || !video.videoUrl) {
      throw new AppError('This video has not finished generating yet.', 400, 'VALIDATION_ERROR');
    }
    return { mediaUrls: [video.videoUrl], mediaType: 'video' };
  }

  throw new AppError(`Unknown media source type: ${sourceType}`, 400, 'VALIDATION_ERROR');
};

// Uploads each file to our own storage (Meta's Content Publishing API
// fetches media from a public URL, it doesn't accept direct binary
// uploads through this flow) and returns the resulting URLs in the same
// order they were uploaded - order matters for a carousel.
const uploadMediaFiles = async (files) => {
  if (!files?.length) return { mediaUrls: null, mediaType: null };

  const isVideo = isVideoMimeType(files[0].mimetype);
  if (isVideo && files.length > 1) {
    throw new AppError('Only one video can be attached per post - multiple files are only supported for an image carousel.', 400, 'VALIDATION_ERROR');
  }
  const allSameKind = files.every((f) => isVideoMimeType(f.mimetype) === isVideo);
  if (!allSameKind) {
    throw new AppError('A post can\'t mix images and video - choose one or the other.', 400, 'VALIDATION_ERROR');
  }

  const urls = [];
  for (const [i, file] of files.entries()) {
    const ext = storedExtension(file);
    const { url } = await storage.saveFile(file.buffer, {
      folder: 'social-posts',
      filename: `post-media-${randomFilenameToken()}-${i}.${ext}`,
    });
    urls.push(url);
  }

  return { mediaUrls: urls, mediaType: isVideo ? 'video' : 'image' };
};

const createPost = async (organizationId, userId, data, files) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);

  const account = await SocialAccount.findOne({ where: { id: data.socialAccountId, organizationId } });
  if (!account) throw new AppError('Connected account not found.', 404, 'NOT_FOUND');

  let calendarEntryId = null;
  if (data.calendarEntryId) {
    const entry = await CalendarEntry.findOne({ where: { id: data.calendarEntryId, organizationId } });
    if (!entry) throw new AppError('Calendar entry not found.', 404, 'NOT_FOUND');
    calendarEntryId = entry.id;
  }

  let mediaUrls;
  let mediaType;
  let assetRefs = null;
  if (data.sourceType && data.sourceId) {
    ({ mediaUrls, mediaType } = await resolveMediaFromSource(organizationId, data.sourceType, data.sourceId));
    if (['creative', 'carousel'].includes(data.sourceType)) {
      // a draft may hold any picture; a scheduled post may only hold ones that are allowed to go out
      if (data.scheduledAt) await assetGate.assertEligible(organizationId, [{ sourceType: data.sourceType, sourceId: data.sourceId }]);
      assetRefs = [{ sourceType: data.sourceType, sourceId: Number(data.sourceId), urls: mediaUrls }];
    }
  } else {
    await assetGate.assertUploadsAllowed(organizationId, files);
    ({ mediaUrls, mediaType } = await uploadMediaFiles(files));
  }

  // Instagram has no concept of a text-only post via the API - every post
  // requires media.
  const adapter = platforms.get(account.platform);
  if (adapter && adapter.requiresMedia && !mediaUrls) {
    throw new AppError(adapter.requiresMediaMessage || `${adapter.label} posts require at least one image or a video.`, 400, 'VALIDATION_ERROR');
  }

  const post = await SocialPost.create({
    organizationId,
    socialAccountId: account.id,
    calendarEntryId,
    platform: account.platform,
    caption: data.caption || null,
    mediaUrls,
    mediaType,
    assetRefs,
    scheduledAt: data.scheduledAt || null,
    status: data.scheduledAt ? 'scheduled' : 'draft',
    createdByUserId: userId,
    source: calendarEntryId ? 'from_calendar' : 'manual',
    // set only by the server's own callers (a checked caption becoming a post), never from a request body: the validators strip these
    qualityStatus: data.qualityStatus || null,
    qualityEvaluationId: data.qualityEvaluationId || null,
    generationProvenance: data.generationProvenance || null,
  });
  return post;
};

// Pulls a starting caption together from an existing plan (Step 16/17) -
// hook + content concept + CTA - since a Calendar Entry was never meant to
// be publish-ready text on its own, just a plan. The user reviews/edits
// before this actually goes anywhere.
const createFromCalendarEntry = async (organizationId, userId, calendarEntryId, socialAccountId, scheduledAt, media = {}) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);

  const entry = await CalendarEntry.findOne({ where: { id: calendarEntryId, organizationId }, include: [{ model: ContentBatchItem, as: 'batchItem', attributes: ['id'] }] });
  if (!entry) throw new AppError('Calendar entry not found.', 404, 'NOT_FOUND');
  // An entry made by a content batch is scheduled from the batch (it carries the captions, picture and approval); doing it here too would post it twice.
  if (entry.batchItem) throw new AppError('This entry is part of a content batch. Approve and schedule it from the batch instead.', 409, 'BELONGS_TO_BATCH');
  if (await SocialPost.count({ where: { organizationId, calendarEntryId: entry.id } })) {
    throw new AppError('This entry already has a post. Open it in Posts to edit or schedule it.', 409, 'ALREADY_HAS_POST');
  }

  const captionParts = [entry.hook, entry.contentConcept, entry.cta].filter(Boolean);
  if (entry.hashtags?.length) captionParts.push(entry.hashtags.join(' '));

  // The person's own picture or video wins; otherwise whatever was already made for the entry.
  let sourceType = media.sourceType || undefined;
  let sourceId = media.sourceId || undefined;
  const hasFiles = !!(media.files && media.files.length);
  if (!hasFiles && !sourceType) {
    if (entry.creativeId) { sourceType = 'creative'; sourceId = entry.creativeId; } else if (entry.videoId) { sourceType = 'video'; sourceId = entry.videoId; }
  }

  const post = await createPost(organizationId, userId, {
    socialAccountId,
    calendarEntryId: entry.id,
    caption: captionParts.join('\n\n'),
    scheduledAt,
    sourceType,
    sourceId,
  }, media.files);
  // Inherit the plan's existing approval decision rather than resetting to
  // pending - if the plan was already approved, requiring a second,
  // redundant approval on the resulting post serves no one.
  if (entry.approvalStatus === 'approved') {
    await post.update({ approvalStatus: 'approved' });
  }
  return post;
};

// Same bridge for Step 19's Captions - an entire phase exists to write
// platform-native copy, but it had no path into the Scheduler beyond
// manually retyping the text.
const createFromCaption = async (organizationId, userId, captionId, socialAccountId, scheduledAt, media = {}) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);

  const caption = await Caption.findOne({ where: { id: captionId, organizationId } });
  if (!caption) throw new AppError('Caption not found.', 404, 'NOT_FOUND');

  const account = await SocialAccount.findOne({ where: { id: socialAccountId, organizationId } });
  if (!account) throw new AppError('Connected account not found.', 404, 'NOT_FOUND');

  if (caption.platform !== account.platform) {
    throw new AppError(
      `This caption was written for ${caption.platform}, not ${account.platform} - captions are platform-native, so pick a matching account or a different caption.`,
      400,
      'VALIDATION_ERROR'
    );
  }

  const text = caption.hashtags?.length ? `${caption.text}\n\n${caption.hashtags.join(' ')}` : caption.text;
  // a caption marked failed only because of what sat next to it (older batches) has nothing wrong with it: it is posted as "needs a read", not blocked
  const status = caption.qualityStatus === 'failed' && !(await captionBlock(organizationId, caption)).blocked ? 'needs_review' : caption.qualityStatus;
  return createPost(organizationId, userId, {
    socialAccountId, caption: text, scheduledAt, sourceType: media.sourceType || undefined, sourceId: media.sourceId || undefined,
    qualityStatus: status || undefined, qualityEvaluationId: caption.qualityEvaluationId || undefined, generationProvenance: caption.generationProvenance || undefined,
  }, media.files);
};

const listPosts = async (organizationId, userId) => {
  await assertMembership(organizationId, userId);
  return SocialPost.findAll({
    where: { organizationId },
    include: [{ model: SocialAccount, as: 'socialAccount', attributes: ['id', 'platform', 'accountName'] }],
    order: [['scheduledAt', 'ASC'], ['createdAt', 'DESC']],
  });
};

const updatePost = async (organizationId, userId, postId, data, files) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const post = await SocialPost.findOne({ where: { id: postId, organizationId } });
  if (!post) throw new AppError('Post not found.', 404, 'NOT_FOUND');
  if (post.status === 'published') {
    throw new AppError('This post has already been published and cannot be edited.', 400, 'VALIDATION_ERROR');
  }
  if (post.needsPublishCheck) throw checkError(post, 0);

  const updates = { caption: data.caption };
  // Edited copy is no longer the text that was quality-checked: it must be read again, and is re-checked for promises the business never made.
  if (post.qualityStatus && typeof data.caption === 'string' && !sameWords(data.caption, post.caption)) {
    updates.qualityStatus = await statusAfterEdit({ organizationId, previousStatus: post.qualityStatus, provenance: post.generationProvenance, text: data.caption });
    updates.generationProvenance = { ...(post.generationProvenance || {}), editedAfterCheck: true };
  }
  if ('scheduledAt' in data) {
    updates.scheduledAt = data.scheduledAt;
    updates.status = data.scheduledAt ? 'scheduled' : 'draft';
  }

  if (updates.status === 'scheduled' && !files?.length) await assetGate.assertPostEligible(organizationId, post);
  if (updates.status === 'scheduled') updates.holdReason = null;

  if (files?.length) {
    await assetGate.assertUploadsAllowed(organizationId, files);
    const { mediaUrls, mediaType } = await uploadMediaFiles(files);
    updates.assetRefs = null;
    updates.mediaUrls = mediaUrls;
    updates.mediaType = mediaType;
  }

  const adapter = platforms.get(post.platform);
  if (adapter && adapter.requiresMedia && !(updates.mediaUrls || post.mediaUrls)) {
    throw new AppError(`${adapter.label} posts require at least one image or a video.`, 400, 'VALIDATION_ERROR');
  }

  await post.update(updates);
  return post;
};

const deletePost = async (organizationId, userId, postId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const post = await SocialPost.findOne({ where: { id: postId, organizationId } });
  if (!post) throw new AppError('Post not found.', 404, 'NOT_FOUND');
  if (post.needsPublishCheck) throw checkError(post, 0);
  await post.destroy();
};

const approvePost = async (organizationId, userId, postId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const post = await SocialPost.findOne({ where: { id: postId, organizationId } });
  if (!post) throw new AppError('Post not found.', 404, 'NOT_FOUND');
  if (post.qualityStatus === 'failed') {
    throw new AppError('This post did not pass the quality check (it says something the business has not stated, such as a price, discount, guarantee or deadline). Edit the text, then approve it.', 422, 'QUALITY_BLOCKED');
  }
  await post.update({ approvalStatus: 'approved' });
  if (post.calendarEntryId) {
    await CalendarEntry.update({ approvalStatus: 'approved' }, { where: { id: post.calendarEntryId, organizationId } });
  }
  return post;
};

const rejectPost = async (organizationId, userId, postId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const post = await SocialPost.findOne({ where: { id: postId, organizationId } });
  if (!post) throw new AppError('Post not found.', 404, 'NOT_FOUND');
  await post.update({ approvalStatus: 'rejected' });
  if (post.calendarEntryId) {
    await CalendarEntry.update({ approvalStatus: 'rejected' }, { where: { id: post.calendarEntryId, organizationId } });
  }
  return post;
};

// The actual publish call. What a given platform needs (Graph calls for Facebook and Instagram, and whatever TikTok, LinkedIn or
// YouTube need later) lives in that platform's adapter - see services/social/platforms. Accurate per each platform's documented
// shapes, but Meta's are untested from this environment (no network route to Meta's servers).
const publishToPlatformInternal = async (post) => {
  const account = await SocialAccount.unscoped().findByPk(post.socialAccountId);
  if (!account) throw new Error('Connected account no longer exists.');

  const adapter = platforms.get(post.platform);
  if (!adapter || !adapter.capabilities.publish) throw new Error(`Unsupported platform: ${post.platform}`);

  // Just before the call that makes the post public, write down that it is about to happen (and which Instagram container). If the answer never arrives, that note is how the
  // app knows the post may be public, instead of treating the silence as a failure and posting again.
  const hooks = { beforeFinalStep: async ({ containerId } = {}) => { await post.update({ publishAttemptAt: new Date(), publishContainerId: containerId || null }); } };
  return adapter.publish(post, account, decrypt(account.accessToken), hooks);
};

// Publishing a post is not undoable, and it cannot be made exactly-once from here: a post can go public on the platform and the answer be lost (a timeout, a dropped connection,
// a crash) before the app writes the result down. What this does instead:
//   - one publish of a post at a time, and a repeat after a recorded success returns the original id (the local lock, runIdempotent);
//   - a note on the post, written before the call that makes it public (publishAttemptAt, plus the Instagram container);
//   - when that call fails with no clear answer from the platform (timeout, 5xx) or the app dies in the middle, the note stays and the post is "needs a check": it is NOT published
//     again automatically. Some minutes later the platform is asked whether it is there (adapter.findPublished): there means published, not there means safe to try again;
//     if it cannot be told, a person decides (resolvePublish).
const RECONCILE_AFTER_MS = 10 * 60 * 1000;
const checkError = (post, minutes) => new AppError(
  minutes
    ? `We are not sure whether this post already went out on ${platformLabel(post)}. We will check in about ${minutes} minute(s); publishing it again now could post it twice.`
    : `We could not confirm whether this post already went out on ${platformLabel(post)}. Look at the ${platformLabel(post)} profile, then choose "It is posted" or "It is not posted" on the post.`,
  409, 'PUBLISH_NEEDS_CHECK'
);
const platformLabel = (post) => { const a = platforms.get(post.platform); return a ? a.label : post.platform; };

const markPublished = async (post, platformPostId) => {
  await post.update({ holdReason: null, status: 'published', publishedAt: new Date(), platformPostId: platformPostId || null, errorMessage: null, publishAttemptAt: null, publishContainerId: null });
  await syncCalendarEntryOnPublish(post);
};

// Asks the platform whether a post with an unknown outcome is there. Returns 'published' | 'not_published' | 'too_early' | 'unknown'.
const reconcile = async (post) => {
  if (!post.needsPublishCheck) return 'not_published';
  if (Date.now() - new Date(post.publishAttemptAt).getTime() < RECONCILE_AFTER_MS) return 'too_early';
  const adapter = platforms.get(post.platform);
  const account = await SocialAccount.unscoped().findByPk(post.socialAccountId);
  if (!adapter || typeof adapter.findPublished !== 'function' || !account) return 'unknown';
  let found;
  try { found = await adapter.findPublished(post, account, decrypt(account.accessToken)); } catch (err) { logHttpError('[socialPost] could not check an uncertain publish:', err); return 'unknown'; }
  if (found && found.state === 'published') { await markPublished(post, found.platformPostId); return 'published'; }
  if (found && found.state === 'not_published') {
    const updates = { publishAttemptAt: null, publishContainerId: null };
    if (post.status === 'failed') updates.errorMessage = `It did not appear on ${platformLabel(post)}. Press Publish to try again.`;
    await post.update(updates);
    return 'not_published';
  }
  return 'unknown';
};

const publishToPlatform = async (post) => {
  if (post.needsPublishCheck) {
    const outcome = await reconcile(post);
    if (outcome === 'published') return post.platformPostId;
    if (outcome !== 'not_published') throw checkError(post, outcome === 'too_early' ? Math.max(1, Math.ceil((RECONCILE_AFTER_MS - (Date.now() - new Date(post.publishAttemptAt).getTime())) / 60000)) : 0);
  }
  await require('./accountStatus.service').assertBusinessActive(post.organizationId);
  // the last check before anything reaches a platform (publish now, the scheduler and "post this" all pass here)
  await assetGate.assertPostEligible(post.organizationId, post);
  return runIdempotent(`social-post-publish-${post.id}`, () => publishToPlatformInternal(post));
};

// What a failed publish leaves on the post. Failed before the call that makes it public, or refused by the platform: a plain failure that can be retried. No clear answer
// after that call was attempted: the outcome is unknown, so keep the note and say so.
const recordPublishFailure = async (post, err) => {
  const message = err.response?.data?.error?.message || err.message || 'Unknown error';
  if (post.publishAttemptAt && isOutcomeUnknown(err)) {
    await post.update({ status: 'failed', errorMessage: `No answer from ${platformLabel(post)} when publishing (${message}). It may or may not be posted, so it will not be tried again on its own. We will check ${platformLabel(post)} shortly.` });
    return message;
  }
  await post.update({ status: 'failed', errorMessage: message, publishAttemptAt: null, publishContainerId: null });
  return message;
};

// If this post was spawned from a Calendar Entry, reflect the real
// outcome back on the plan - otherwise the calendar silently stays on
// "planned" forever even after the content actually goes out, which is
// exactly the kind of drift a "plan" and its "execution" shouldn't have.
const syncCalendarEntryOnPublish = async (post) => {
  if (!post.calendarEntryId) return;
  try {
    await CalendarEntry.update({ status: 'published' }, { where: { id: post.calendarEntryId, organizationId: post.organizationId } });
  } catch (err) {
    console.error(`[socialPost] failed to sync calendar entry ${post.calendarEntryId} after publish:`, err.message);
  }
};

// Same real, stable Meta error code already used for Meta Ads - a
// revoked/expired access token, code 190 (OAuthException). Left
// undetected here specifically, every future scheduled post for this
// account would keep silently failing one by one, with nothing pointing
// the person back to the actual cause: the connection itself, not
// anything wrong with each individual post.

const markAccountRevokedIfNeeded = async (post, err) => {
  const adapter = platforms.get(post.platform);
  const isRevoked = (adapter && adapter.isRevokedTokenError) || isMetaRevokedTokenError;
  if (!isRevoked(err)) return;
  const account = await SocialAccount.findByPk(post.socialAccountId);
  if (account && account.status !== 'revoked') await account.update({ status: 'revoked' });
};

const publishNow = async (organizationId, userId, postId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const post = await SocialPost.findOne({ where: { id: postId, organizationId } });
  if (!post) throw new AppError('Post not found.', 404, 'NOT_FOUND');
  if (post.approvalStatus !== 'approved') {
    throw new AppError('This post must be approved before it can be published.', 400, 'VALIDATION_ERROR');
  }

  try {
    const platformPostId = await publishToPlatform(post);
    await markPublished(post, platformPostId);
    return post;
  } catch (err) {
    // Another publish of this exact post is already running - that is not
    // a failure of THIS post, and must not flip it to failed while the
    // other attempt may be about to succeed.
    if (['OPERATION_IN_PROGRESS', 'PUBLISH_NEEDS_CHECK', 'ASSET_NOT_APPROVED'].includes(err.code)) throw err;
    logHttpError('[socialPost] publish failed:', err);
    const message = await recordPublishFailure(post, err);
    await markAccountRevokedIfNeeded(post, err);
    throw new AppError(`Publishing failed: ${message}`, 502, 'PUBLISH_ERROR');
  }
};

// Called by the background poller (see socialPost.scheduler.js) - only
// approved + scheduled + due posts are eligible. This is the real gate:
// an unapproved post never auto-publishes no matter how overdue it is.
const findDuePosts = async () => {
  return SocialPost.findAll({
    where: {
      status: 'scheduled',
      approvalStatus: 'approved',
      scheduledAt: { [Op.lte]: new Date() },
      ...await require('./accountStatus.service').activeOnly(),
    },
  });
};

const autoPublishDuePost = async (post) => {
  try {
    const platformPostId = await publishToPlatform(post);
    await markPublished(post, platformPostId);
    console.log(`[socialPost] auto-published post ${post.id} (${post.platform})`);
  } catch (err) {
    // Someone else (a manual publish, or another scheduler instance) is
    // already publishing this exact post - nothing for this run to do,
    // and definitely not a failure to record against the post.
    if (err.code === 'OPERATION_IN_PROGRESS' || err.code === 'BUSINESS_SUSPENDED') return; // suspended a moment ago: it waits, and is not a failure
    if (err.code === 'ASSET_NOT_APPROVED') {
      // not a publishing failure. Its time has come, so it goes back to drafts for a new time instead of going out the moment someone approves the picture.
      await post.update({ status: 'draft', scheduledAt: null, holdReason: err.message });
      return;
    }
    if (err.code === 'PUBLISH_NEEDS_CHECK') { console.log(`[socialPost] post ${post.id} waits for a check before it can be published again`); return; }
    logHttpError(`[socialPost] auto-publish failed for post ${post.id}:`, err);
    await recordPublishFailure(post, err);
    await markAccountRevokedIfNeeded(post, err);
  }
};

// The background check: posts whose outcome is unknown and old enough to ask the platform about. Never publishes anything itself.
const reconcileUncertainPublishes = async ({ organizationId = null } = {}) => {
  const posts = await SocialPost.findAll({
    where: { ...(organizationId ? { organizationId } : await require('./accountStatus.service').activeOnly()), publishAttemptAt: { [Op.ne]: null, [Op.lt]: new Date(Date.now() - RECONCILE_AFTER_MS) }, platformPostId: null, status: { [Op.in]: ['scheduled', 'failed'] } },
    limit: 50,
  });
  const counts = { published: 0, not_published: 0, unknown: 0 };
  for (const post of posts) { const r = await reconcile(post); if (counts[r] !== undefined) counts[r] += 1; }
  return counts;
};

// The person's own answer when the platform could not tell: they looked at the profile.
const resolvePublish = async (organizationId, userId, postId, outcome) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const post = await SocialPost.findOne({ where: { id: postId, organizationId } });
  if (!post) throw new AppError('Post not found.', 404, 'NOT_FOUND');
  if (!post.needsPublishCheck) throw new AppError('This post does not need a check.', 400, 'VALIDATION_ERROR');
  if (outcome === 'published') await markPublished(post, null);
  else await post.update({ status: 'failed', errorMessage: 'Marked as not posted. Press Publish to try again.', publishAttemptAt: null, publishContainerId: null });
  return post;
};

// "Post this picture, carousel or video now, or at a time": one request that makes the post for each chosen account, approves it (pressing the button is the approval) and then
// either publishes it at once or leaves it scheduled to go out by itself. Each account is its own post, so one failing (an expired connection, a platform refusal) never stops
// the others; the answer says what happened to each. A post whose publishing failed is kept (it can be tried again from Drafts) rather than lost.
const PAST_GRACE_MS = 60 * 1000;
const INSTAGRAM_CAROUSEL_MAX = 10;

const publishFromSource = async (organizationId, userId, { sourceType, sourceId, caption, accountIds, scheduledAt }) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);

  const ids = [...new Set((accountIds || []).map(Number).filter(Boolean))];
  if (!ids.length) throw new AppError('Choose at least one account to post to.', 422, 'ACCOUNT_REQUIRED');
  const accounts = await SocialAccount.findAll({ where: { id: ids, organizationId } });
  if (accounts.length !== ids.length) throw new AppError('One of the chosen accounts was not found.', 404, 'NOT_FOUND');

  let when = null;
  if (scheduledAt) {
    when = new Date(scheduledAt);
    if (Number.isNaN(when.getTime())) throw new AppError('That is not a valid date and time.', 422, 'VALIDATION_ERROR');
    if (when.getTime() <= Date.now() - PAST_GRACE_MS) {
      throw new AppError('That time has already passed, and an approved post goes out at its time. Choose a later date and time, or publish it now.', 422, 'SCHEDULE_IN_PAST');
    }
  }

  const { mediaUrls } = await resolveMediaFromSource(organizationId, sourceType, sourceId); // also proves the picture/carousel/video is finished and belongs to this workspace
  if (accounts.some((a) => a.platform === 'instagram') && mediaUrls.length > INSTAGRAM_CAROUSEL_MAX) {
    throw new AppError(`Instagram carousels can have at most ${INSTAGRAM_CAROUSEL_MAX} slides; this one has ${mediaUrls.length}. Post it to Facebook only, or make a shorter carousel.`, 422, 'TOO_MANY_SLIDES');
  }

  if (['creative', 'carousel'].includes(sourceType)) await assetGate.assertEligible(organizationId, [{ sourceType, sourceId }]);

  const results = [];
  for (const account of accounts) {
    const base = { accountId: account.id, platform: account.platform, accountName: account.accountName };
    if (account.status && account.status !== 'connected') {
      results.push({ ...base, outcome: 'failed', message: `${account.accountName || account.platform} is not connected right now. Reconnect it in Settings > Connected accounts.` });
      continue;
    }
    let post = null;
    try {
      post = await createPost(organizationId, userId, { socialAccountId: account.id, caption: caption || '', scheduledAt: when ? when.toISOString() : null, sourceType, sourceId });
      await post.update({ approvalStatus: 'approved' });
      if (when) { results.push({ ...base, outcome: 'scheduled', postId: post.id, scheduledAt: when.toISOString() }); continue; }
      await publishNow(organizationId, userId, post.id);
      results.push({ ...base, outcome: 'published', postId: post.id });
    } catch (err) {
      results.push({ ...base, outcome: 'failed', postId: post ? post.id : null, message: err.message || 'It did not go through.', kept: !!post });
    }
  }
  return { results, slides: mediaUrls.length };
};

module.exports = {
  publishFromSource,
  reconcileUncertainPublishes,
  resolvePublish,
  createPost,
  createFromCalendarEntry,
  createFromCaption,
  listPosts,
  updatePost,
  deletePost,
  approvePost,
  rejectPost,
  publishNow,
  findDuePosts,
  autoPublishDuePost,
};
