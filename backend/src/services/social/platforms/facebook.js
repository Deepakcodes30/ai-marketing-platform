const axios = require('axios');
const { graphBaseFor } = require('../graphBase');
const { looksLikeOurs, hasRecognisableText, windowStart } = require('../publishOutcome');

// Facebook Page adapter: what the app can do with a connected Facebook Page.
// The publish routine is the one that used to live in socialPost.service.js, unchanged except for the Graph host, which now
// comes from the account (graphBaseFor).

const publish = async (post, account, accessToken, hooks = {}) => {
  // Facebook has no prepared container: the one call that posts is the "final step". The app records that it is about to make it, so a lost answer is not mistaken for a failure.
  const beforeFinalStep = hooks.beforeFinalStep || (async () => {});
  const base = graphBaseFor(account);
  const isCarousel = post.mediaType === 'image' && post.mediaUrls?.length > 1;

  if (post.mediaType === 'video') {
    await beforeFinalStep({});
    const response = await axios.post(`${base}/${account.platformAccountId}/videos`, null, {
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
      const response = await axios.post(`${base}/${account.platformAccountId}/photos`, null, {
        params: { url, published: false, access_token: accessToken },
      });
      photoIds.push(response.data.id);
    }
    const attachedMedia = photoIds.map((id) => ({ media_fbid: id }));
    await beforeFinalStep({});
    const response = await axios.post(`${base}/${account.platformAccountId}/feed`, null, {
      params: {
        message: post.caption || '',
        attached_media: JSON.stringify(attachedMedia),
        access_token: accessToken,
      },
    });
    return response.data.id;
  }

  if (post.mediaType === 'image') {
    await beforeFinalStep({});
    const response = await axios.post(`${base}/${account.platformAccountId}/photos`, null, {
      params: { url: post.mediaUrls[0], caption: post.caption || '', access_token: accessToken },
    });
    return response.data.post_id || response.data.id;
  }

  await beforeFinalStep({});
  const response = await axios.post(`${base}/${account.platformAccountId}/feed`, null, {
    params: { message: post.caption || '', access_token: accessToken },
  });
  return response.data.id;
};


// followers_count is the right field for a Page (fan_count, the older "likes", is a different and less useful number).
const fetchFollowers = async (account, accessToken) => {
  const response = await axios.get(`${graphBaseFor(account)}/${account.platformAccountId}`, {
    params: { fields: 'followers_count', access_token: accessToken },
  });
  return response.data.followers_count;
};

// After a lost answer: did the Page get this post? Only said when it can be PROVED:
//   - "published": exactly one post inside the attempt's time window has our exact text, and no other post of ours already owns it;
//   - "not_published": the whole window was read (newest first, page by page, until a post older than the window turned up or the list ended) and nothing in it has our text;
//   - "unknown" (a person decides): the post has no text of its own (a time alone cannot tell it from any other post), two or more posts match, or the window could not be read in full
//     (too many posts in it, or a page of the list failed to load). Guessing here either posts twice (a false "not there") or hides a failure (a false "there").
const PAGE_SIZE = 50;
const MAX_PAGES = 8; // 400 posts inside a window of minutes is far beyond any Page; if it happens, a person decides
const findPublished = async (post, account, accessToken) => {
  if (!hasRecognisableText(post.caption)) return { state: 'unknown', reason: 'no_caption' };
  const start = windowStart(post.publishAttemptAt);
  const items = []; let after = null; let covered = false;
  for (let page = 0; page < MAX_PAGES && !covered; page += 1) {
    const response = await axios.get(`${graphBaseFor(account)}/${account.platformAccountId}/published_posts`, {
      params: { fields: 'id,message,created_time', limit: PAGE_SIZE, access_token: accessToken, ...(after ? { after } : {}) }, timeout: 15000,
    }); // a failure on any page throws: the caller treats it as unknown
    const data = (response.data && response.data.data) || [];
    items.push(...data);
    after = response.data && response.data.paging && response.data.paging.next && response.data.paging.cursors && response.data.paging.cursors.after;
    const oldest = data.length ? new Date(data[data.length - 1].created_time).getTime() : null;
    covered = !after || data.length === 0 || (Number.isFinite(oldest) && oldest < start);
  }
  if (!covered) return { state: 'unknown', reason: 'window_too_large' };
  const hits = items.filter((i) => looksLikeOurs({ created: i.created_time, text: i.message }, post.caption, post.publishAttemptAt));
  // a post that another of our posts already recorded is that post, not this one
  const { SocialPost } = require('../../../models');
  const claimed = hits.length ? new Set((await SocialPost.findAll({ where: { platformPostId: hits.map((i) => i.id) }, attributes: ['id', 'platformPostId'] })).filter((p) => p.id !== post.id).map((p) => p.platformPostId)) : new Set();
  const mine = hits.filter((i) => !claimed.has(i.id));
  if (mine.length === 1) return { state: 'published', platformPostId: mine[0].id };
  if (mine.length > 1) return { state: 'unknown', reason: 'ambiguous' };
  return { state: 'not_published' };
};

module.exports = {
  platform: 'facebook',
  label: 'Facebook',
  capabilities: { publish: true, followers: true, inbox: true, importPosts: true, insights: true },
  requiresMedia: false,
  publish,
  findPublished,
  fetchFollowers,
};
