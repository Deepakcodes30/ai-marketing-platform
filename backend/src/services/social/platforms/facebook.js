const axios = require('axios');
const { graphBaseFor } = require('../graphBase');
const { looksLikeOurs } = require('../publishOutcome');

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

// After a lost answer: did the Page get this post? Looks at the Page's recent published posts for one created since the attempt with our text. Called only some minutes later, so a post
// that went through is listed by then; "not there" is then a fair "not published".
const findPublished = async (post, account, accessToken) => {
  const response = await axios.get(`${graphBaseFor(account)}/${account.platformAccountId}/published_posts`, {
    params: { fields: 'id,message,created_time', limit: 25, access_token: accessToken }, timeout: 15000,
  });
  const items = (response.data && response.data.data) || [];
  const hit = items.find((i) => looksLikeOurs({ created: i.created_time, text: i.message }, post.caption, post.publishAttemptAt));
  return hit ? { state: 'published', platformPostId: hit.id } : { state: 'not_published' };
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
