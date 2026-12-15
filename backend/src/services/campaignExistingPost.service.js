const axios = require('axios');
const { CampaignDraft, CampaignDraftAdSet, CampaignDraftAd, SocialAccount } = require('../models');
const { assertMembership } = require('./organizationAccess.service');
const { decrypt } = require('../utils/tokenEncryption.util');
const { logHttpError } = require('../utils/httpErrorLog.util');
const { graphBaseFor } = require('./social/graphBase');
const AppError = require('../errors/AppError');

// An ad built from a post that already exists on the business's Facebook Page or Instagram account, like "Use existing post" on Meta's own ad creation.
// The posts are read live from Meta for the Page the draft runs on; the one chosen is saved on the draft ad as a small snapshot (what it said, its picture, its link), and at approval
// Meta is given the post itself (object_story_id for a Facebook post, source_instagram_media_id for an Instagram one) - no new creative is made.
const EDITOR_ROLES = ['owner', 'admin', 'editor'];
const PLATFORMS = ['facebook', 'instagram'];
const LIST_LIMIT = 24;
const TIMEOUT = 15000;

const badRequest = (message) => new AppError(message, 400, 'VALIDATION_ERROR');

const loadDraftPage = async (organizationId, draft) => {
  if (!draft.pageId) throw badRequest('This draft has no Facebook Page on record, so there are no posts to choose from.');
  const page = await SocialAccount.unscoped().findOne({ where: { id: draft.pageId, organizationId, platform: 'facebook', status: 'connected' } });
  if (!page) throw badRequest("This campaign's Facebook Page is no longer connected. Reconnect it under Social Accounts to choose from its posts.");
  return page;
};

// The Page's own access token (reading its posts needs it). One that is missing or unreadable means the Page must be connected again.
const pageToken = (page) => {
  try {
    const token = decrypt(page.accessToken);
    if (token) return token;
  } catch (err) { /* handled below */ }
  throw badRequest("This campaign's Facebook Page needs to be connected again before its posts can be read. Reconnect it under Social Accounts.");
};

// The Instagram account linked to this exact Page, asked of Meta now (an organization can hold several Pages).
const linkedInstagramId = async (page, token) => {
  try {
    const res = await axios.get(`${graphBaseFor(page)}/${page.platformAccountId}`, { params: { fields: 'instagram_business_account', access_token: token }, timeout: TIMEOUT });
    return (res.data && res.data.instagram_business_account && res.data.instagram_business_account.id) || null;
  } catch (err) {
    logHttpError('[campaignExistingPost] could not read the Instagram account linked to the Page', err);
    throw new AppError('Meta did not answer when asked for this Page\'s Instagram account. Try again in a moment.', 502, 'META_ERROR');
  }
};

// Meta says whether an Instagram post can be used as an ad. Unknown (field missing) is treated as usable; Meta's own check at approval is the final word.
const instagramEligibility = (info) => {
  if (!info || typeof info !== 'object') return { eligible: true, reason: null };
  if (info.eligible_to_boost === false) {
    const why = info.boost_ineligible_reason;
    return { eligible: false, reason: typeof why === 'string' && why ? why : 'Meta says this post cannot be used as an ad.' };
  }
  return { eligible: true, reason: null };
};

const fromFacebook = (page, raw) => {
  const types = ((raw.attachments && raw.attachments.data) || []).map((a) => String(a.media_type || '').toLowerCase());
  return {
    platform: 'facebook',
    id: raw.id,
    pageId: page.platformAccountId,
    message: raw.message || '',
    imageUrl: raw.full_picture || null,
    permalink: raw.permalink_url || null,
    mediaType: types[0] || 'status',
    createdAt: raw.created_time || null,
    eligible: true,
    reason: null,
  };
};

const fromInstagram = (page, igId, raw) => {
  const elig = instagramEligibility(raw.boost_eligibility_info);
  const type = String(raw.media_type || '').toLowerCase();
  return {
    platform: 'instagram',
    id: raw.id,
    pageId: page.platformAccountId,
    instagramUserId: igId,
    message: raw.caption || '',
    imageUrl: type === 'video' ? (raw.thumbnail_url || null) : (raw.media_url || raw.thumbnail_url || null),
    permalink: raw.permalink || null,
    mediaType: type || 'image',
    createdAt: raw.timestamp || null,
    eligible: elig.eligible,
    reason: elig.reason,
  };
};

const FB_FIELDS = 'id,message,created_time,full_picture,permalink_url,attachments{media_type}';
const IG_FIELDS = 'id,caption,media_type,media_url,thumbnail_url,permalink,timestamp,boost_eligibility_info';

const findDraft = async (organizationId, draftId) => {
  const draft = await CampaignDraft.findOne({ where: { id: draftId, organizationId } });
  if (!draft) throw new AppError('Campaign draft not found.', 404, 'NOT_FOUND');
  return draft;
};

// The newest posts of the draft's Page (facebook) or of the Instagram account linked to it (instagram).
const listPosts = async (organizationId, userId, draftId, platform) => {
  await assertMembership(organizationId, userId);
  if (!PLATFORMS.includes(platform)) throw badRequest('Choose facebook or instagram.');
  const draft = await findDraft(organizationId, draftId);
  const page = await loadDraftPage(organizationId, draft);
  const token = pageToken(page);
  try {
    if (platform === 'facebook') {
      const res = await axios.get(`${graphBaseFor(page)}/${page.platformAccountId}/published_posts`, { params: { fields: FB_FIELDS, limit: LIST_LIMIT, access_token: token }, timeout: TIMEOUT });
      return { platform, posts: ((res.data && res.data.data) || []).map((raw) => fromFacebook(page, raw)) };
    }
    const igId = await linkedInstagramId(page, token);
    if (!igId) return { platform, posts: [], notLinked: true };
    const res = await axios.get(`${graphBaseFor(page)}/${igId}/media`, { params: { fields: IG_FIELDS, limit: LIST_LIMIT, access_token: token }, timeout: TIMEOUT });
    return { platform, posts: ((res.data && res.data.data) || []).map((raw) => fromInstagram(page, igId, raw)) };
  } catch (err) {
    if (err instanceof AppError) throw err;
    logHttpError('[campaignExistingPost] could not list posts', err);
    throw new AppError('Meta did not return your posts right now. Try again in a moment.', 502, 'META_ERROR');
  }
};

// One post, read again from Meta at the moment of choosing - and proved to belong to this Page / this Instagram account (an id typed by hand must not reach another business's post).
const readOwnPost = async (page, token, platform, postId) => {
  const id = String(postId || '').trim();
  if (!/^[0-9A-Za-z_]{4,64}$/.test(id)) throw badRequest('That post id is not valid.');
  try {
    if (platform === 'facebook') {
      if (!id.startsWith(`${page.platformAccountId}_`)) throw badRequest('That post is not on this campaign\'s Facebook Page.');
      const res = await axios.get(`${graphBaseFor(page)}/${id}`, { params: { fields: FB_FIELDS, access_token: token }, timeout: TIMEOUT });
      return fromFacebook(page, res.data || { id });
    }
    const igId = await linkedInstagramId(page, token);
    if (!igId) throw badRequest('No Instagram account is linked to this campaign\'s Facebook Page.');
    const res = await axios.get(`${graphBaseFor(page)}/${id}`, { params: { fields: `${IG_FIELDS},owner`, access_token: token }, timeout: TIMEOUT });
    const raw = res.data || {};
    if (raw.owner && raw.owner.id && String(raw.owner.id) !== String(igId)) throw badRequest('That post is not on the Instagram account linked to this campaign\'s Page.');
    return fromInstagram(page, igId, { ...raw, id: raw.id || id });
  } catch (err) {
    if (err instanceof AppError) throw err;
    const status = err.response && err.response.status;
    if (status === 400 || status === 404) throw new AppError('That post could not be found. It may have been deleted - choose another.', 404, 'NOT_FOUND');
    logHttpError('[campaignExistingPost] could not read the post', err);
    throw new AppError('Meta did not answer when checking that post. Try again in a moment.', 502, 'META_ERROR');
  }
};

// Puts an existing post into a draft ad in place of its creative.
const setAdPost = async (organizationId, userId, adId, { platform, postId }) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  if (!PLATFORMS.includes(platform)) throw badRequest('Choose facebook or instagram.');
  const ad = await CampaignDraftAd.findOne({
    where: { id: adId },
    include: [{ model: CampaignDraftAdSet, as: 'adSet', required: true, include: [{ model: CampaignDraft, as: 'campaignDraft', required: true, where: { organizationId } }] }],
  });
  if (!ad) throw new AppError('Ad not found.', 404, 'NOT_FOUND');
  const draft = ad.adSet.campaignDraft;
  if (draft.status !== 'draft') throw badRequest('This campaign has already been approved and can no longer be edited.');
  if (draft.catalogId) throw badRequest('A catalog ad shows your catalog products, so it cannot use an existing post.');
  if (ad.adSet.placement && String(ad.adSet.placement).toUpperCase() !== 'AUTOMATIC') {
    throw badRequest(`An existing post runs as it is on automatic placements. This ad set is set to ${ad.adSet.placement}: change its placement to Automatic first, or pick a creative.`);
  }
  const page = await loadDraftPage(organizationId, draft);
  const post = await readOwnPost(page, pageToken(page), platform, postId);
  if (!post.eligible) throw badRequest(`That post cannot be used as an ad: ${post.reason}`);
  const { eligible, reason, ...snapshot } = post;
  await ad.update({
    existingPost: snapshot,
    creativeSourceType: null,
    creativeSourceId: null,
    creativeSelection: { source: 'person', existingPost: platform },
    cardLinks: null, // the cards of a carousel no longer apply
  });
  return ad.toJSON();
};

module.exports = { listPosts, setAdPost, readOwnPost, instagramEligibility, PLATFORMS };
