// What a batch of posts looks like while a worker is making it in the background, and when it ends with some posts failed. Pure functions, so they are tested without a browser.

export const POLL_MS = 3000;

export const isBatchActive = (batch) => !!batch && batch.status === 'generating';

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
  if (p.planning) return 'Planning your days…';
  if (isBatchActive(batch)) return `Making your posts… ${p.done} of ${p.total} done${p.failed ? ` (${p.failed} failed)` : ''}`;
  if (batch.status === 'partial') return `${p.ready} of ${p.total} posts are ready; ${p.failed} failed. You can try the failed ones again.`;
  if (batch.status === 'failed') return `None of the ${p.total} posts could be made. You can try them again.`;
  return p.needsReview ? `All ${p.total} posts are made; ${p.needsReview} should be read before they go out.` : `All ${p.total} posts are made.`;
};

export const batchStatusLabel = (status) => ({ generating: 'making…', ready: 'ready', partial: 'some failed', failed: 'failed' }[status] || status || '');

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
