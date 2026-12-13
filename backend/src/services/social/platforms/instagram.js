const axios = require('axios');
const { graphBaseFor } = require('../graphBase');

// Instagram adapter: what the app can do with a connected Instagram Business/Creator account, however it was connected
// (through a Facebook Page, or directly with Instagram Login). The publish routine is the one that used to live in
// socialPost.service.js, unchanged except for the Graph host, which now comes from the account (graphBaseFor).

// Instagram prepares a video (or a carousel) after the container is created, in the background. Publishing before it says FINISHED fails with "media is not ready", so the
// container is checked first: FINISHED publishes; ERROR and EXPIRED stop with Instagram's own explanation; IN_PROGRESS is waited on, with growing gaps, until a deadline.
// A short network or server hiccup on the check is just checked again. Past the deadline nothing is published and the post is marked failed with a message saying it was
// still processing, so pressing Publish again later is safe (an unpublished container is never a post, and Instagram discards it after a day).
const wait = { deadlineMs: 120 * 1000, firstDelayMs: 3000, maxDelayMs: 10000 };
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const processingError = (message, code) => Object.assign(new Error(message), { code });

const waitUntilReady = async (base, containerId, accessToken, what) => {
  const started = Date.now();
  let delay = wait.firstDelayMs;
  for (;;) {
    let data = null;
    try {
      ({ data } = await axios.get(`${base}/${containerId}`, { params: { fields: 'status_code,status', access_token: accessToken }, timeout: 15000 }));
    } catch (err) {
      const code = err.response && err.response.status;
      if (code && code < 500 && code !== 429) throw err; // a real refusal (bad or expired token, no permission) is not waited out; anything else is a hiccup
    }
    const status = data && data.status_code;
    if (status === 'FINISHED') return;
    if (status === 'ERROR' || status === 'EXPIRED') {
      const detail = data.status ? `: ${data.status}` : '';
      throw processingError(status === 'EXPIRED'
        ? `Instagram dropped the ${what} before it was published (it expired while waiting)${detail}`
        : `Instagram could not process the ${what}${detail}`, 'MEDIA_PROCESSING_FAILED');
    }
    if (Date.now() - started + delay > wait.deadlineMs) {
      throw processingError(`Instagram is still processing the ${what}, so it was not published yet. Try Publish again in a few minutes.`, 'MEDIA_STILL_PROCESSING');
    }
    await sleep(delay);
    delay = Math.min(delay * 2, wait.maxDelayMs);
  }
};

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
    await waitUntilReady(base, createResponse.data.id, accessToken, 'video');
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
    await waitUntilReady(base, carouselResponse.data.id, accessToken, 'carousel');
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
  wait, // exposed so tests can shorten the waits
};
