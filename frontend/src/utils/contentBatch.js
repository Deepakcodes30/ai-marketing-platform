// What a batch of posts looks like while a worker is making it in the background, and when it ends with some posts failed. Pure functions, so they are tested without a browser.

export const POLL_MS = 3000;

export const isBatchActive = (batch) => !!batch && batch.status === 'generating';
export const isBatchPaused = (batch) => !!batch && batch.status === 'paused';
// what a person can do with the batch right now: pause while it is being made, resume when paused; deleting is always possible
export const batchActions = (batch) => ({ canPause: isBatchActive(batch), canResume: isBatchPaused(batch), canDelete: !!batch });

// A post whose video is still being made: the batch is "ready", but a video will still join a post, so the screen keeps asking (and stops when the last video has arrived).
export const waitingForVideo = (item) => !!item && !!item.pendingVideoId && (!item.pendingVideo || item.pendingVideo.status === 'pending');
export const videosPending = (batch) => Number(batch && batch.counts && batch.counts.videoPending) || 0;
export const isBatchBusy = (batch) => isBatchActive(batch) || videosPending(batch) > 0;

// The batch's counts as the server gives them (total, queued, generating, ready, failed, needsReview). A batch just created has none yet: it is still being planned.
export const progressOf = (batch) => {
  const c = (batch && batch.counts) || {};
  const total = Number(c.total) || 0;
  const done = (Number(c.ready) || 0) + (Number(c.failed) || 0);
  return { total, done, ready: Number(c.ready) || 0, failed: Number(c.failed) || 0, needsReview: Number(c.needsReview) || 0, planning: isBatchActive(batch) && total === 0 };
};

// One line for the person: where the batch is, in words.
export const progressLine = (batch) => {
  if (!batch) return '';
  const p = progressOf(batch);
  if (batch.status === 'failed' && p.total === 0) return batch.errorMessage ? `The plan could not be made: ${batch.errorMessage}` : 'The plan could not be made. Nothing was charged.';
  if (isBatchPaused(batch)) { const left = Number((batch.counts || {}).queued) || 0; return p.total === 0 ? 'Paused before the plan was made. Nothing was charged. Resume to carry on.' : `Paused. ${p.ready} of ${p.total} posts are made${left ? `; ${left} not started, and not charged` : ''}. Resume to make the rest.`; }
  if (p.planning) return 'Planning your days…';
  if (isBatchActive(batch)) return `Making your posts… ${p.done} of ${p.total} done${p.failed ? ` (${p.failed} failed)` : ''}`;
  if (batch.status === 'partial') return `${p.ready} of ${p.total} posts are ready; ${p.failed} failed. You can try the failed ones again.`;
  if (batch.status === 'failed') return `None of the ${p.total} posts could be made. You can try them again.`;
  return p.needsReview ? `All ${p.total} posts are made; ${p.needsReview} should be read before they go out.` : `All ${p.total} posts are made.`;
};

export const batchStatusLabel = (status) => ({ generating: 'making…', paused: 'paused', ready: 'ready', partial: 'some failed', failed: 'failed' }[status] || status || '');

// How one post is shown: still waiting, being written, failed (with the reason), or made.
export const itemState = (item) => {
  const s = item && item.status;
  if (s === 'queued') return { kind: 'waiting', label: 'Waiting its turn…' };
  if (s === 'generating') return { kind: 'working', label: 'Being written…' };
  if (s === 'failed') return { kind: 'failed', label: item.errorMessage || 'This post could not be made.' };
  return { kind: 'done', label: '' };
};

// the post can be made again on its own
export const canRetry = (item) => !!item && item.status === 'failed';

// What "schedule the ready days" will take: posts that are made, have a real picture or video, passed their checks and are not waiting for a video. The server decides the same way.
export const hasAsset = (item) => !!item && !!(item.creativeId || item.videoId || item.carouselId);
export const isSchedulable = (item) => !!item && item.status === 'ready' && hasAsset(item) && !item.needsReview && !item.pendingVideoId;
export const schedulableCount = (batch) => ((batch && batch.items) || []).filter(isSchedulable).length;
// posts the person must look at on their own: made and usable but flagged, or waiting for a video
// Posts that have a caption which failed its quality check: they are skipped when everything is scheduled at once, until that caption is edited.
export const captionFixCount = (batch) => ((batch && batch.items) || []).filter((i) => i.status === 'ready' && (i.captions || []).some((c) => c.qualityStatus === 'failed')).length;
// The same words, give or take spacing and line breaks: saving them again is not an edit and changes nothing about the caption's check.
export const sameWords = (a, b) => String(a == null ? '' : a).replace(/\s+/g, ' ').trim() === String(b == null ? '' : b).replace(/\s+/g, ' ').trim();
export const readFirstCount = (batch) => ((batch && batch.items) || []).filter((i) => i.status === 'ready' && hasAsset(i) && i.needsReview).length;
export const videoWaitingCount = (batch) => ((batch && batch.items) || []).filter((i) => i.status === 'ready' && waitingForVideo(i)).length;

export const SCHEDULE_NOTE = 'Approving schedules these posts and approves them: each goes out by itself at its planned time. A post marked "Read first" is left out, so you can check it and approve it on its own.';
export const TIMEZONE_REQUIRED = 'TIMEZONE_REQUIRED';
export const needsTimezone = (error) => !!error && !!error.data && error.data.code === TIMEZONE_REQUIRED;

// The result of scheduling, in words: how many days were scheduled and approved (with the clock time and zone they use), and why the others were not.
export const scheduleSummary = (result) => {
  const r = result || {}; const done = r.scheduled || []; const skipped = r.skipped || [];
  const approved = done.filter((d) => d.approved !== false).length;
  const zone = r.timezone ? ` (times are in ${r.timezone})` : '';
  const head = done.length
    ? `${done.length} day${done.length === 1 ? '' : 's'} scheduled${approved === done.length ? ' and approved: they will be published at the planned times' : ''}${zone}.`
    : 'Nothing was scheduled.';
  return { headline: `${head}${skipped.length ? ` ${skipped.length} day${skipped.length === 1 ? '' : 's'} left out (reasons below).` : ''}`, done, skipped };
};

// Time zones for the business setting. The browser knows the list; the person's own zone is the starting choice.
// Some browsers still report an older name for a zone (Chrome says Asia/Calcutta for India); the current name is shown when this browser accepts it.
const RENAMED = { 'Asia/Calcutta': 'Asia/Kolkata', 'Asia/Katmandu': 'Asia/Kathmandu', 'Asia/Saigon': 'Asia/Ho_Chi_Minh', 'Asia/Rangoon': 'Asia/Yangon', 'Europe/Kiev': 'Europe/Kyiv', 'America/Buenos_Aires': 'America/Argentina/Buenos_Aires' };
const known = (tz) => { try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return true; } catch { return false; } };
const currentName = (tz) => (RENAMED[tz] && known(RENAMED[tz]) ? RENAMED[tz] : tz);
export const browserTimezone = () => { try { return currentName(Intl.DateTimeFormat().resolvedOptions().timeZone || ''); } catch { return ''; } };
export const timezoneOptions = (current) => {
  let all = [];
  try { all = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : []; } catch { all = []; }
  const set = new Set(all.map(currentName));
  for (const z of ['UTC', ...Object.values(RENAMED)]) if (known(z)) set.add(z);
  if (!set.size) ['Asia/Kolkata', 'UTC'].forEach((z) => set.add(z));
  const list = [...set].sort();
  return current && !set.has(current) ? [current, ...list] : list;
};

// Which account each platform posts from when nothing was chosen: the one connected account of that platform (the first, if there are several). A platform with no connected account has none.
// Nothing is posted from an account the person did not have connected; a platform can still be skipped by choosing "Skip this platform".
export const defaultAccounts = (accounts, platforms) => {
  const out = {};
  for (const p of platforms || []) {
    const mine = (accounts || []).filter((a) => a.platform === p && a.status === 'connected');
    if (mine.length) out[p] = String(mine[0].id);
  }
  return out;
};
export const ACCOUNT_REQUIRED = 'ACCOUNT_REQUIRED';
// A platform in the post with no connected account behind it: the screen says so instead of offering a button that cannot work.
export const platformsWithoutAccount = (captions, accounts) => [...new Set((captions || []).map((c) => c.platform))].filter((p) => !(accounts || []).some((a) => a.platform === p && a.status === 'connected'));
