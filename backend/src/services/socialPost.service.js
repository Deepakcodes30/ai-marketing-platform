const { logHttpError } = require('../utils/httpErrorLog.util');
const { Op } = require('sequelize');
const axios = require('axios');
const { SocialPost, SocialAccount, CalendarEntry, Creative, Carousel, Video, Caption } = require('../models');
const { isMetaRevokedTokenError } = require('../utils/metaErrors.util');
const { randomFilenameToken } = require('../utils/randomFilename.util');
const { assertMembership } = require('./organizationAccess.service');
const { runIdempotent } = require('./idempotency.service');
const { decrypt } = require('../utils/tokenEncryption.util');
const { isVideoMimeType, storedExtension } = require('../middlewares/upload.middleware');
const storage = require('./storage');
const env = require('../config/env');
const { statusAfterEdit } = require('./contentPipeline.service');
const AppError = require('../errors/AppError');

const EDITOR_ROLES = ['owner', 'admin', 'editor'];
const GRAPH_BASE = `https://graph.facebook.com/${env.meta.graphApiVersion}`;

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
  if (data.sourceType && data.sourceId) {
    ({ mediaUrls, mediaType } = await resolveMediaFromSource(organizationId, data.sourceType, data.sourceId));
  } else {
    ({ mediaUrls, mediaType } = await uploadMediaFiles(files));
  }

  // Instagram has no concept of a text-only post via the API - every post
  // requires media.
  if (account.platform === 'instagram' && !mediaUrls) {
    throw new AppError('Instagram posts require at least one image or a video - Meta\'s API has no text-only post type.', 400, 'VALIDATION_ERROR');
  }

  const post = await SocialPost.create({
    organizationId,
    socialAccountId: account.id,
    calendarEntryId,
    platform: account.platform,
    caption: data.caption || null,
    mediaUrls,
    mediaType,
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
const createFromCalendarEntry = async (organizationId, userId, calendarEntryId, socialAccountId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);

  const entry = await CalendarEntry.findOne({ where: { id: calendarEntryId, organizationId } });
  if (!entry) throw new AppError('Calendar entry not found.', 404, 'NOT_FOUND');

  const captionParts = [entry.hook, entry.contentConcept, entry.cta].filter(Boolean);
  if (entry.hashtags?.length) captionParts.push(entry.hashtags.join(' '));

  const post = await createPost(organizationId, userId, {
    socialAccountId,
    calendarEntryId: entry.id,
    caption: captionParts.join('\n\n'),
  });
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
const createFromCaption = async (organizationId, userId, captionId, socialAccountId, scheduledAt) => {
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
  return createPost(organizationId, userId, {
    socialAccountId, caption: text, scheduledAt,
    qualityStatus: caption.qualityStatus || undefined, qualityEvaluationId: caption.qualityEvaluationId || undefined, generationProvenance: caption.generationProvenance || undefined,
  });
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

  const updates = { caption: data.caption };
  // Edited copy is no longer the text that was quality-checked: it must be read again, and is re-checked for promises the business never made.
  if (post.qualityStatus && typeof data.caption === 'string' && data.caption !== post.caption) {
    updates.qualityStatus = await statusAfterEdit({ organizationId, previousStatus: post.qualityStatus, provenance: post.generationProvenance, text: data.caption });
    updates.generationProvenance = { ...(post.generationProvenance || {}), editedAfterCheck: true };
  }
  if ('scheduledAt' in data) {
    updates.scheduledAt = data.scheduledAt;
    updates.status = data.scheduledAt ? 'scheduled' : 'draft';
  }

  if (files?.length) {
    const { mediaUrls, mediaType } = await uploadMediaFiles(files);
    updates.mediaUrls = mediaUrls;
    updates.mediaType = mediaType;
  }

  if (post.platform === 'instagram' && !(updates.mediaUrls || post.mediaUrls)) {
    throw new AppError('Instagram posts require at least one image or a video.', 400, 'VALIDATION_ERROR');
  }

  await post.update(updates);
  return post;
};

const deletePost = async (organizationId, userId, postId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const post = await SocialPost.findOne({ where: { id: postId, organizationId } });
  if (!post) throw new AppError('Post not found.', 404, 'NOT_FOUND');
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

const publishFacebook = async (post, account, accessToken) => {
  const isCarousel = post.mediaType === 'image' && post.mediaUrls?.length > 1;

  if (post.mediaType === 'video') {
    const response = await axios.post(`${GRAPH_BASE}/${account.platformAccountId}/videos`, null, {
      params: { file_url: post.mediaUrls[0], description: post.caption || '', access_token: accessToken },
    });
    return response.data.id;
  }

  if (isCarousel) {
    // Upload each photo unpublished first to get a photo ID, then
    // reference all of them in one feed post via attached_media - this is
    // Facebook's real (documented) multi-photo post pattern, distinct
    // from Instagram's carousel container approach below.
    const photoIds = [];
    for (const url of post.mediaUrls) {
      const response = await axios.post(`${GRAPH_BASE}/${account.platformAccountId}/photos`, null, {
        params: { url, published: false, access_token: accessToken },
      });
      photoIds.push(response.data.id);
    }
    const attachedMedia = photoIds.map((id) => ({ media_fbid: id }));
    const response = await axios.post(`${GRAPH_BASE}/${account.platformAccountId}/feed`, null, {
      params: {
        message: post.caption || '',
        attached_media: JSON.stringify(attachedMedia),
        access_token: accessToken,
      },
    });
    return response.data.id;
  }

  if (post.mediaType === 'image') {
    const response = await axios.post(`${GRAPH_BASE}/${account.platformAccountId}/photos`, null, {
      params: { url: post.mediaUrls[0], caption: post.caption || '', access_token: accessToken },
    });
    return response.data.post_id || response.data.id;
  }

  const response = await axios.post(`${GRAPH_BASE}/${account.platformAccountId}/feed`, null, {
    params: { message: post.caption || '', access_token: accessToken },
  });
  return response.data.id;
};

const publishInstagram = async (post, account, accessToken) => {
  const isCarousel = post.mediaType === 'image' && post.mediaUrls.length > 1;

  if (post.mediaType === 'video') {
    const createResponse = await axios.post(`${GRAPH_BASE}/${account.platformAccountId}/media`, null, {
      params: {
        video_url: post.mediaUrls[0],
        media_type: 'REELS',
        caption: post.caption || '',
        access_token: accessToken,
      },
    });
    const publishResponse = await axios.post(`${GRAPH_BASE}/${account.platformAccountId}/media_publish`, null, {
      params: { creation_id: createResponse.data.id, access_token: accessToken },
    });
    return publishResponse.data.id;
  }

  if (isCarousel) {
    // Each image first becomes its own unpublished item container, then a
    // parent CAROUSEL container references them all in order via
    // "children" - Meta's real, documented (and only) way to build an IG
    // carousel, distinct from a single image post below.
    const itemIds = [];
    for (const url of post.mediaUrls) {
      const response = await axios.post(`${GRAPH_BASE}/${account.platformAccountId}/media`, null, {
        params: { image_url: url, is_carousel_item: true, access_token: accessToken },
      });
      itemIds.push(response.data.id);
    }
    const carouselResponse = await axios.post(`${GRAPH_BASE}/${account.platformAccountId}/media`, null, {
      params: {
        media_type: 'CAROUSEL',
        children: itemIds.join(','),
        caption: post.caption || '',
        access_token: accessToken,
      },
    });
    const publishResponse = await axios.post(`${GRAPH_BASE}/${account.platformAccountId}/media_publish`, null, {
      params: { creation_id: carouselResponse.data.id, access_token: accessToken },
    });
    return publishResponse.data.id;
  }

  const createResponse = await axios.post(`${GRAPH_BASE}/${account.platformAccountId}/media`, null, {
    params: { image_url: post.mediaUrls[0], caption: post.caption || '', access_token: accessToken },
  });
  const publishResponse = await axios.post(`${GRAPH_BASE}/${account.platformAccountId}/media_publish`, null, {
    params: { creation_id: createResponse.data.id, access_token: accessToken },
  });
  return publishResponse.data.id;
};

// The actual Meta publish call. Accurate per Meta's real documented Graph
// API shapes for every combination (single image, image carousel, video/
// Reel) on both platforms, but untested from this environment - no
// network route to Meta's servers, same situation as every OAuth/Graph
// call in Step 26/27.
const publishToMetaInternal = async (post) => {
  const account = await SocialAccount.unscoped().findByPk(post.socialAccountId);
  if (!account) throw new Error('Connected account no longer exists.');

  const accessToken = decrypt(account.accessToken);

  if (post.platform === 'facebook') return publishFacebook(post, account, accessToken);
  if (post.platform === 'instagram') return publishInstagram(post, account, accessToken);
  throw new Error(`Unsupported platform: ${post.platform}`);
};

// Closes security audit #8/#9 for social publishing. A real post going out
// twice is publicly visible and can't be undone from here, so this is
// keyed per post: the manual "publish now" button and the background
// scheduler both funnel through this one function, so a double-click, a
// retry, or the scheduler racing a manual publish can only ever publish a
// given post once - a repeat gets the original real platform post id back
// instead of posting again. (Meta's Graph API has no idempotency-key
// support for feed posts, so this is our own guard, not Meta's.)
const publishToMeta = async (post) => runIdempotent(`social-post-publish-${post.id}`, () => publishToMetaInternal(post));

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
  if (!isMetaRevokedTokenError(err)) return;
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
    const platformPostId = await publishToMeta(post);
    await post.update({ status: 'published', publishedAt: new Date(), platformPostId, errorMessage: null });
    await syncCalendarEntryOnPublish(post);
    return post;
  } catch (err) {
    // Another publish of this exact post is already running - that is not
    // a failure of THIS post, and must not flip it to failed while the
    // other attempt may be about to succeed.
    if (err.code === 'OPERATION_IN_PROGRESS') throw err;
    const message = err.response?.data?.error?.message || err.message || 'Unknown error';
    logHttpError('[socialPost] publish failed:', err);
    await post.update({ status: 'failed', errorMessage: message });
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
    },
  });
};

const autoPublishDuePost = async (post) => {
  try {
    const platformPostId = await publishToMeta(post);
    await post.update({ status: 'published', publishedAt: new Date(), platformPostId, errorMessage: null });
    await syncCalendarEntryOnPublish(post);
    console.log(`[socialPost] auto-published post ${post.id} (${post.platform})`);
  } catch (err) {
    // Someone else (a manual publish, or another scheduler instance) is
    // already publishing this exact post - nothing for this run to do,
    // and definitely not a failure to record against the post.
    if (err.code === 'OPERATION_IN_PROGRESS') return;
    const message = err.response?.data?.error?.message || err.message || 'Unknown error';
    logHttpError(`[socialPost] auto-publish failed for post ${post.id}:`, err);
    await post.update({ status: 'failed', errorMessage: message });
    await markAccountRevokedIfNeeded(post, err);
  }
};

module.exports = {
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
