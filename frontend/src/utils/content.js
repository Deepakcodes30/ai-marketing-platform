// What the Content workspace shows, as plain functions of data the app already fetches (social posts, calendar entries, content batches). No React, no network.
// Nothing here invents data: an empty list stays empty and the page says so.

const time = (iso) => { const t = iso ? new Date(iso).getTime() : NaN; return Number.isFinite(t) ? t : null; };
const byTime = (key, dir) => (a, b) => {
  const x = time(a[key]); const y = time(b[key]);
  if (x === null && y === null) return 0;
  if (x === null) return 1;
  if (y === null) return -1;
  return dir === 'asc' ? x - y : y - x;
};

// Drafts: posts not yet approved or scheduled, plus posts that failed to publish (they need another look). Awaiting approval first, then failed, then the rest, newest first.
export const isAwaitingApproval = (p) => p.status === 'draft' && p.approvalStatus === 'pending';
// Scheduled but not approved: the Scheduler only publishes approved posts, so this one will pass its time without going out unless someone approves it.
export const blockedByApproval = (p) => p.status === 'scheduled' && p.approvalStatus === 'pending';
export const groupPosts = (posts = []) => {
  const list = Array.isArray(posts) ? posts : [];
  const rank = (p) => (isAwaitingApproval(p) ? 0 : p.status === 'failed' ? 1 : 2);
  const drafts = list.filter((p) => p.status === 'draft' || p.status === 'failed')
    .sort((a, b) => rank(a) - rank(b) || byTime('createdAt', 'desc')(a, b));
  const scheduled = list.filter((p) => p.status === 'scheduled').sort(byTime('scheduledAt', 'asc'));
  const published = list.filter((p) => p.status === 'published').sort((a, b) => byTime('publishedAt', 'desc')(a, b) || byTime('scheduledAt', 'desc')(a, b));
  return { drafts, scheduled, published, awaiting: drafts.filter(isAwaitingApproval), pending: list.filter((p) => (p.status === 'draft' || p.status === 'scheduled') && p.approvalStatus === 'pending'), failed: drafts.filter((p) => p.status === 'failed') };
};

// Calendar entries from today through the next 7 days (dates are YYYY-MM-DD, compared as text so time zones cannot shift them).
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const thisWeek = (entries = [], today = new Date()) => {
  const from = ymd(today); const end = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 6); const to = ymd(end);
  return (Array.isArray(entries) ? entries : []).filter((e) => e.scheduledDate >= from && e.scheduledDate <= to)
    .sort((a, b) => (a.scheduledDate < b.scheduledDate ? -1 : a.scheduledDate > b.scheduledDate ? 1 : 0));
};

export const recentBatches = (batches = [], n = 3) => (Array.isArray(batches) ? batches : []).slice().sort(byTime('createdAt', 'desc')).slice(0, n);

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
export const batchLine = (b) => {
  const n = Number(b.requestedCount) || 0;
  const what = plural(n, 'post', 'posts');
  if (b.status === 'generating') return `Generating ${what}`;
  if (b.status === 'failed') return `${what} - generation failed`;
  return `${what} ready to review`;
};

// The four counts on the Overview strip. Each says where it goes.
export const overviewCounts = (groups) => [
  // Same number as Home's "awaiting approval": every draft or scheduled post still pending, since a scheduled one that is not approved will not go out.
  { key: 'awaiting', label: 'Awaiting approval', value: groups.pending.length, href: '/content/library?type=posts' },
  { key: 'scheduled', label: 'Scheduled', value: groups.scheduled.length, href: '/content/scheduled' },
  { key: 'published', label: 'Published', value: groups.published.length, href: '/content/published' },
  { key: 'failed', label: 'Failed to publish', value: groups.failed.length, href: '/content/drafts' },
];

export const snippet = (text, max = 140) => {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
};

// ---- Calendar: what each planned day and each post looks like --------------------------------------------------------------------------------------------------
// A planned day (calendar entry) can have posts made from it. The chip says where that stands, so a day that was only PLANNED by the AI reads differently from one that is
// scheduled or already published. Order of importance: published, scheduled (approved: it will go out), waiting for approval, failed, otherwise just planned.
export const entryState = (entry) => {
  const posts = Array.isArray(entry && entry.posts) ? entry.posts : [];
  if (entry && entry.approvalStatus === 'rejected') return 'rejected';
  if (posts.some((p) => p.status === 'published')) return 'published';
  if (posts.some((p) => p.status === 'scheduled' && p.approvalStatus === 'approved')) return 'scheduled';
  if (posts.some((p) => (p.status === 'draft' || p.status === 'scheduled') && p.approvalStatus === 'pending')) return 'awaiting';
  if (posts.some((p) => p.status === 'failed')) return 'failed';
  if (entry && entry.status === 'published') return 'published';
  return 'planned';
};
export const ENTRY_STATE_LABEL = { planned: 'Planned', scheduled: 'Scheduled', published: 'Published', awaiting: 'Needs approval', failed: 'Failed', rejected: 'Rejected' };

// The local calendar day (YYYY-MM-DD) of a moment, so a post scheduled for 11pm shows on the day the person sees it.
export const dayOf = (iso) => { const t = time(iso); if (t === null) return null; return ymd(new Date(t)); };
export const clockOf = (iso) => { const t = time(iso); return t === null ? '' : new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); };

// Posts with no planned day behind them (written or uploaded directly) still belong on the calendar, on the day they go out or went out.
export const postsWithoutEntry = (posts = []) => (Array.isArray(posts) ? posts : [])
  .filter((p) => !p.calendarEntryId && ['scheduled', 'published'].includes(p.status))
  .map((p) => ({ ...p, day: dayOf(p.status === 'published' ? (p.publishedAt || p.scheduledAt) : p.scheduledAt) }))
  .filter((p) => p.day);

// The one-line text of a chip: the topic first (the thing a person recognises), with the time when it is scheduled.
export const chipText = (entry) => {
  const state = entryState(entry);
  const post = (entry.posts || []).find((p) => p.status === 'scheduled' && p.approvalStatus === 'approved');
  const when = state === 'scheduled' && post ? ` · ${clockOf(post.scheduledAt)}` : '';
  const what = entry.topic || `${entry.platform} ${entry.format}`;
  return `${what}${when}`;
};
