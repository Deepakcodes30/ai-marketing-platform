// Posting a finished carousel to connected accounts, now or at a time: plain functions (no React, no network).
export const INSTAGRAM_CAROUSEL_MAX = 10;
export const PUBLISH_PLATFORMS = ['instagram', 'facebook'];

// Every finished frame of a carousel in posting order (the cover, then the slides): what the platform will receive.
export const carouselFrames = (carousel) => {
  const c = carousel || {};
  return [c.coverImageUrl, ...(Array.isArray(c.slides) ? c.slides : []).map((s) => s && s.imageUrl)].filter((u) => typeof u === 'string' && u);
};
export const canPublish = (carousel) => !!carousel && carousel.status === 'completed' && carouselFrames(carousel).length > 0;

// The accounts a carousel can go to: connected Instagram and Facebook accounts. Instagram takes at most 10 slides, so those accounts are listed but switched off, with the reason.
export const publishTargets = (accounts, slideCount) => (accounts || [])
  .filter((a) => a && a.status === 'connected' && PUBLISH_PLATFORMS.includes(a.platform))
  .map((a) => ({ id: a.id, platform: a.platform, name: a.accountName || a.platform, blocked: a.platform === 'instagram' && slideCount > INSTAGRAM_CAROUSEL_MAX
    ? `Instagram carousels can have at most ${INSTAGRAM_CAROUSEL_MAX} slides; this one has ${slideCount}.` : '' }));

// The first usable account of each platform is chosen to begin with, so the person only has to press the button (they can untick it).
export const defaultTargets = (targets) => {
  const seen = new Set(); const ids = [];
  for (const t of targets) { if (!t.blocked && !seen.has(t.platform)) { seen.add(t.platform); ids.push(String(t.id)); } }
  return ids;
};

// '' when fine; otherwise what is wrong with the chosen time. `when` is a datetime-local value (the person's own clock).
export const whenProblem = (when, now = Date.now()) => {
  if (!when) return '';
  const t = new Date(when).getTime();
  if (Number.isNaN(t)) return 'That is not a valid date and time.';
  if (t <= now - 60000) return 'That time has already passed. Choose a later time, or publish now.';
  return '';
};

export const publishLabel = (count, when) => {
  const n = count === 1 ? '1 account' : `${count} accounts`;
  return when ? `Schedule for ${n}` : `Publish to ${n} now`;
};

// `sourceType` is 'carousel' (the default) or 'video'; `sourceId` (or the older `carouselId`) is its id.
export const publishBody = ({ carouselId, sourceId, sourceType = 'carousel', accountIds, caption, when }) => ({
  sourceType, sourceId: sourceId !== undefined ? sourceId : carouselId, accountIds: accountIds.map(Number), caption: caption || '', ...(when ? { scheduledAt: new Date(when).toISOString() } : {}),
});

// One line for the whole attempt, from the server's per-account results.
export const summarizeResults = (results) => {
  const list = results || [];
  const count = (o) => list.filter((r) => r.outcome === o).length;
  const parts = [];
  if (count('published')) parts.push(`${count('published')} published`);
  if (count('scheduled')) parts.push(`${count('scheduled')} scheduled`);
  if (count('failed')) parts.push(`${count('failed')} did not go through`);
  return parts.join(', ') || 'Nothing was posted.';
};

// The carousel as the create screen holds it (its parts) in the shape the publish panel reads.
export const carouselFromParts = (parts) => {
  const images = (parts && parts.images) || [];
  return { id: parts && parts.id, status: 'completed', coverImageUrl: images[0] || null, slides: images.slice(1).map((imageUrl) => ({ imageUrl })) };
};

// A finished video, as the publish panel reads it: one file to post (a Reel on Instagram, a video on Facebook).
export const canPublishVideo = (video) => !!video && video.status === 'completed' && typeof video.videoUrl === 'string' && !!video.videoUrl;

// Lists that hold things still being made (a carousel or video that is "pending") are asked again every few seconds, so the finished one appears without a reload.
// A row that has been pending for more than half an hour is not waited for (it is stuck, not slow), so the page never asks forever.
export const PENDING_POLL_MS = 5000;
export const hasPendingWithin = (items, now = Date.now(), maxAgeMs = 30 * 60 * 1000) =>
  (items || []).some((i) => i && i.status === 'pending' && (!i.createdAt || now - new Date(i.createdAt).getTime() < maxAgeMs));
