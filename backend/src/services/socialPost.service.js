const axios = require('axios');
const { Op } = require('sequelize');
const { SocialPost, SocialAccount, CalendarEntry } = require('../models');
const { assertMembership } = require('./organizationAccess.service');
const { decrypt } = require('../utils/tokenEncryption.util');
const env = require('../config/env');
const AppError = require('../errors/AppError');

const EDITOR_ROLES = ['owner', 'admin', 'editor'];
const GRAPH_BASE = `https://graph.facebook.com/${env.meta.graphApiVersion}`;

const createPost = async (organizationId, userId, data) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);

  const account = await SocialAccount.findOne({
    where: { id: data.socialAccountId, organizationId },
  });
  if (!account) throw new AppError('Connected account not found.', 404, 'NOT_FOUND');

  // Instagram has no concept of a text-only post via the API - every post
  // requires media. Refusing this up front avoids a confusing failure at
  // Meta's API later.
  if (account.platform === 'instagram' && !data.mediaUrl) {
    throw new AppError('Instagram posts require an image - Meta\'s API has no text-only post type.', 400, 'VALIDATION_ERROR');
  }

  const post = await SocialPost.create({
    organizationId,
    socialAccountId: account.id,
    calendarEntryId: data.calendarEntryId || null,
    platform: account.platform,
    caption: data.caption || null,
    mediaUrl: data.mediaUrl || null,
    scheduledAt: data.scheduledAt || null,
    status: data.scheduledAt ? 'scheduled' : 'draft',
    createdByUserId: userId,
    source: data.calendarEntryId ? 'from_calendar' : 'manual',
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

  return createPost(organizationId, userId, {
    socialAccountId,
    calendarEntryId: entry.id,
    caption: captionParts.join('\n\n'),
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

const updatePost = async (organizationId, userId, postId, data) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const post = await SocialPost.findOne({ where: { id: postId, organizationId } });
  if (!post) throw new AppError('Post not found.', 404, 'NOT_FOUND');
  if (post.status === 'published') {
    throw new AppError('This post has already been published and cannot be edited.', 400, 'VALIDATION_ERROR');
  }

  const updates = { ...data };
  if ('scheduledAt' in data) {
    updates.status = data.scheduledAt ? 'scheduled' : 'draft';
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
  await post.update({ approvalStatus: 'approved' });
  return post;
};

const rejectPost = async (organizationId, userId, postId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const post = await SocialPost.findOne({ where: { id: postId, organizationId } });
  if (!post) throw new AppError('Post not found.', 404, 'NOT_FOUND');
  await post.update({ approvalStatus: 'rejected' });
  return post;
};

// The actual Meta publish call. Accurate per Meta's real documented Graph
// API shapes, but untested from this environment - no network route to
// Meta's servers, same situation as every OAuth/Graph call in Step 26.
// Instagram is genuinely a two-step process (create a media container,
// then publish it) - not a simplification, that's really how it works.
const publishToMeta = async (post) => {
  const account = await SocialAccount.unscoped().findByPk(post.socialAccountId);
  if (!account) throw new Error('Connected account no longer exists.');

  const accessToken = decrypt(account.accessToken);

  if (post.platform === 'facebook') {
    if (post.mediaUrl) {
      const response = await axios.post(`${GRAPH_BASE}/${account.platformAccountId}/photos`, null, {
        params: { url: post.mediaUrl, caption: post.caption || '', access_token: accessToken },
      });
      return response.data.post_id || response.data.id;
    }
    const response = await axios.post(`${GRAPH_BASE}/${account.platformAccountId}/feed`, null, {
      params: { message: post.caption || '', access_token: accessToken },
    });
    return response.data.id;
  }

  if (post.platform === 'instagram') {
    const createResponse = await axios.post(`${GRAPH_BASE}/${account.platformAccountId}/media`, null, {
      params: { image_url: post.mediaUrl, caption: post.caption || '', access_token: accessToken },
    });
    const creationId = createResponse.data.id;

    const publishResponse = await axios.post(`${GRAPH_BASE}/${account.platformAccountId}/media_publish`, null, {
      params: { creation_id: creationId, access_token: accessToken },
    });
    return publishResponse.data.id;
  }

  throw new Error(`Unsupported platform: ${post.platform}`);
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
    return post;
  } catch (err) {
    const message = err.response?.data?.error?.message || err.message || 'Unknown error';
    console.error('[socialPost] publish failed:', err.response?.data || err.message);
    await post.update({ status: 'failed', errorMessage: message });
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
    console.log(`[socialPost] auto-published post ${post.id} (${post.platform})`);
  } catch (err) {
    const message = err.response?.data?.error?.message || err.message || 'Unknown error';
    console.error(`[socialPost] auto-publish failed for post ${post.id}:`, err.response?.data || err.message);
    await post.update({ status: 'failed', errorMessage: message });
  }
};

module.exports = {
  createPost,
  createFromCalendarEntry,
  listPosts,
  updatePost,
  deletePost,
  approvePost,
  rejectPost,
  publishNow,
  findDuePosts,
  autoPublishDuePost,
};
