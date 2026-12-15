const axios = require('axios');
const { graphBaseFor } = require('../graphBase');
const { looksLikeOurs } = require('../publishOutcome');

// Instagram adapter: what the app can do with a connected Instagram Business/Creator account, however it was connected
// (through a Facebook Page, or directly with Instagram Login). The publish routine is the one that used to live in
// socialPost.service.js, unchanged except for the Graph host, which now comes from the account (graphBaseFor).

// Instagram prepares every post after its container is created, in the background: it downloads the picture or video from our link and checks it. Publishing before the container
// says FINISHED fails with "Media ID is not available" (error 9007, subcode 2207027), so the container is checked first (for a single picture too, which is usually ready in a second or
// two but not always, and for each slide of a carousel before the carousel is built from them): FINISHED publishes; ERROR and EXPIRED stop with Instagram's own explanation; IN_PROGRESS is waited on, with growing gaps, until a deadline.
// A short network or server hiccup on the check is just checked again. Past the deadline nothing is published and the post is marked failed with a message saying it was
// still processing, so pressing Publish again later is safe (an unpublished container is never a post, and Instagram discards it after a day).
const wait = { deadlineMs: 120 * 1000, firstDelayMs: 3000, maxDelayMs: 10000 };
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const processingError = (message, code) => Object.assign(new Error(message), { code });

const waitUntilReady = async (base, containerId, accessToken, what, startedAt = Date.now()) => {
  const started = startedAt;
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

// Instagram's own "not ready yet" refusal of the publish call (a definite no: nothing was published). It is answered by waiting for the container and asking again, a few times at most.
const isNotReadyYet = (err) => {
  const e = err && err.response && err.response.data && err.response.data.error;
  return !!e && (Number(e.code) === 9007 || Number(e.error_subcode) === 2207027);
};
const PUBLISH_TRIES = 3;
const publishContainer = async (base, account, containerId, accessToken, what, startedAt) => {
  for (let attempt = 1; ; attempt += 1) {
    try {
      const response = await axios.post(`${base}/${account.platformAccountId}/media_publish`, null, { params: { creation_id: containerId, access_token: accessToken } });
      return response.data.id;
    } catch (err) {
      if (!isNotReadyYet(err) || attempt >= PUBLISH_TRIES) {
        if (isNotReadyYet(err)) throw processingError(`Instagram was not done preparing the ${what}, so it was not published. Try Publish again in a minute.`, 'MEDIA_STILL_PROCESSING');
        throw err;
      }
      await waitUntilReady(base, containerId, accessToken, what, startedAt);
      await sleep(wait.firstDelayMs);
    }
  }
};

const publish = async (post, account, accessToken, hooks = {}) => {
  // Called right before the one call that makes the post public, with the prepared container, so the app can record that it is about to publish it.
  const beforeFinalStep = hooks.beforeFinalStep || (async () => {});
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
    const startedAt = Date.now();
    await waitUntilReady(base, createResponse.data.id, accessToken, 'video', startedAt);
    await beforeFinalStep({ containerId: createResponse.data.id });
    return publishContainer(base, account, createResponse.data.id, accessToken, 'video', startedAt);
  }

  if (isCarousel) {
    // Each image first becomes its own unpublished item container, then a
    // parent CAROUSEL container references them all in order via
    // "children" - Meta's real, documented (and only) way to build an IG
    // carousel, distinct from a single image post below.
    const startedAt = Date.now();
    const itemIds = [];
    for (const url of post.mediaUrls) {
      const response = await axios.post(`${base}/${account.platformAccountId}/media`, null, {
        params: { image_url: url, is_carousel_item: true, access_token: accessToken },
      });
      itemIds.push(response.data.id);
    }
    // The carousel is built from its slides, so each slide has to be ready first (all of them were created above, so they download side by side and this mostly checks once each).
    for (const [i, id] of itemIds.entries()) await waitUntilReady(base, id, accessToken, `slide ${i + 1}`, startedAt);
    const carouselResponse = await axios.post(`${base}/${account.platformAccountId}/media`, null, {
      params: {
        media_type: 'CAROUSEL',
        children: itemIds.join(','),
        caption: post.caption || '',
        access_token: accessToken,
      },
    });
    await waitUntilReady(base, carouselResponse.data.id, accessToken, 'carousel', startedAt);
    await beforeFinalStep({ containerId: carouselResponse.data.id });
    return publishContainer(base, account, carouselResponse.data.id, accessToken, 'carousel', startedAt);
  }

  const createResponse = await axios.post(`${base}/${account.platformAccountId}/media`, null, {
    params: { image_url: post.mediaUrls[0], caption: post.caption || '', access_token: accessToken },
  });
  const startedAt = Date.now();
  await waitUntilReady(base, createResponse.data.id, accessToken, 'image', startedAt);
  await beforeFinalStep({ containerId: createResponse.data.id });
  return publishContainer(base, account, createResponse.data.id, accessToken, 'image', startedAt);
};

// After a lost answer: was the prepared container published? Instagram keeps a status on the container itself (PUBLISHED once it went out), which is exact, unlike searching the
// profile. FINISHED / IN_PROGRESS / ERROR / EXPIRED all mean it did not go out. The post's id is then looked up best-effort (it can stay empty; the post is still marked published).
const findPublished = async (post, account, accessToken) => {
  const base = graphBaseFor(account);
  if (!post.publishContainerId) return { state: 'unknown' };
  const status = await axios.get(`${base}/${post.publishContainerId}`, { params: { fields: 'status_code', access_token: accessToken }, timeout: 15000 });
  const code = status.data && status.data.status_code;
  if (code !== 'PUBLISHED') return ['FINISHED', 'IN_PROGRESS', 'ERROR', 'EXPIRED'].includes(code) ? { state: 'not_published' } : { state: 'unknown' };
  let platformPostId = null;
  try {
    const recent = await axios.get(`${base}/${account.platformAccountId}/media`, { params: { fields: 'id,caption,timestamp', limit: 10, access_token: accessToken }, timeout: 15000 });
    const hit = ((recent.data && recent.data.data) || []).find((i) => looksLikeOurs({ created: i.timestamp, text: i.caption }, post.caption, post.publishAttemptAt));
    platformPostId = hit ? hit.id : null;
  } catch (err) { /* the id is a nicety; the fact that it was published is what matters */ }
  return { state: 'published', platformPostId };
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
  findPublished,
  fetchFollowers,
  wait, // exposed so tests can shorten the waits
};
