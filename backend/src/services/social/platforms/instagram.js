const axios = require('axios');
const { graphBaseFor } = require('../graphBase');

// Instagram adapter: what the app can do with a connected Instagram Business/Creator account, however it was connected
// (through a Facebook Page, or directly with Instagram Login). The publish routine is the one that used to live in
// socialPost.service.js, unchanged except for the Graph host, which now comes from the account (graphBaseFor).

const publish = async (post, account, accessToken) => {
  const base = graphBaseFor(account);
  const isCarousel = post.mediaType === 'image' && post.mediaUrls.length > 1;

  if (post.mediaType === 'video') {
    const createResponse = await axios.post(`${base}/${account.platformAccountId}/media`, null, {
      params: {
        video_url: post.mediaUrls[0],
        media_type: 'REELS',
        caption: post.caption || '',
        access_token: accessToken,
      },
    });
    const publishResponse = await axios.post(`${base}/${account.platformAccountId}/media_publish`, null, {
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
      const response = await axios.post(`${base}/${account.platformAccountId}/media`, null, {
        params: { image_url: url, is_carousel_item: true, access_token: accessToken },
      });
      itemIds.push(response.data.id);
    }
    const carouselResponse = await axios.post(`${base}/${account.platformAccountId}/media`, null, {
      params: {
        media_type: 'CAROUSEL',
        children: itemIds.join(','),
        caption: post.caption || '',
        access_token: accessToken,
      },
    });
    const publishResponse = await axios.post(`${base}/${account.platformAccountId}/media_publish`, null, {
      params: { creation_id: carouselResponse.data.id, access_token: accessToken },
    });
    return publishResponse.data.id;
  }

  const createResponse = await axios.post(`${base}/${account.platformAccountId}/media`, null, {
    params: { image_url: post.mediaUrls[0], caption: post.caption || '', access_token: accessToken },
  });
  const publishResponse = await axios.post(`${base}/${account.platformAccountId}/media_publish`, null, {
    params: { creation_id: createResponse.data.id, access_token: accessToken },
  });
  return publishResponse.data.id;
};

const fetchFollowers = async (account, accessToken) => {
  const response = await axios.get(`${graphBaseFor(account)}/${account.platformAccountId}`, {
    params: { fields: 'followers_count', access_token: accessToken },
  });
  return response.data.followers_count;
};

module.exports = {
  platform: 'instagram',
  label: 'Instagram',
  capabilities: { publish: true, followers: true, inbox: true, importPosts: true, insights: true },
  // Instagram has no text-only post through the API: every post needs media.
  requiresMedia: true,
  requiresMediaMessage: "Instagram posts require at least one image or a video - Meta's API has no text-only post type.",
  publish,
  fetchFollowers,
};
