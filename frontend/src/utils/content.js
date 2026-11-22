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
