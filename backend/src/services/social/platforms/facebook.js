const axios = require('axios');
const { graphBaseFor } = require('../graphBase');

// Facebook Page adapter: what the app can do with a connected Facebook Page.
// The publish routine is the one that used to live in socialPost.service.js, unchanged except for the Graph host, which now
// comes from the account (graphBaseFor).

const publish = async (post, account, accessToken) => {
  const base = graphBaseFor(account);
  const isCarousel = post.mediaType === 'image' && post.mediaUrls?.length > 1;

  if (post.mediaType === 'video') {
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
    const response = await axios.post(`${base}/${account.platformAccountId}/photos`, null, {
      params: { url: post.mediaUrls[0], caption: post.caption || '', access_token: accessToken },
    });
    return response.data.post_id || response.data.id;
  }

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

module.exports = {
  platform: 'facebook',
  label: 'Facebook',
  capabilities: { publish: true, followers: true, inbox: true, importPosts: true, insights: true },
  requiresMedia: false,
  publish,
  fetchFollowers,
};
