// A planned calendar entry becoming a post, as plain data and functions so every rule can be tested. The backend builds the draft's text from the plan
// (hook, idea, call to action, hashtags) and takes the picture from the entry or the person's upload; this decides what the calendar offers for an entry.

// 'batch' = made by a content batch (scheduled from the batch), 'posted' = already has a post, 'open' = a post can be made.
export const postStateOf = (entry) => {
  if (!entry) return 'open';
  if (entry.batchItem) return 'batch';
  if (Array.isArray(entry.posts) && entry.posts.length) return 'posted';
  return 'open';
};

// The connected accounts on the entry's platform (the entry's platform is free text, so case is ignored).
export const accountsForEntry = (accounts = [], entry) => {
  const platform = String((entry && entry.platform) || '').trim().toLowerCase();
  return (accounts || []).filter((a) => a && a.status === 'connected' && String(a.platform || '').toLowerCase() === platform);
};

// Whether the entry already carries a picture or video of its own.
export const entryHasMedia = (entry) => !!(entry && ((entry.creative && entry.creative.imageUrl) || (entry.video && entry.video.videoUrl) || entry.creativeId || entry.videoId));

// Instagram cannot post text alone, so an Instagram entry with no picture needs the person's upload.
export const needsPicture = (entry) => !!entry && String(entry.platform || '').trim().toLowerCase() === 'instagram' && !entryHasMedia(entry);

// The words of the draft, the same as the backend writes them, so the person sees what they will get.
export const draftCaption = (entry) => {
  if (!entry) return '';
  const parts = [entry.hook, entry.contentConcept, entry.cta].filter(Boolean);
  if (Array.isArray(entry.hashtags) && entry.hashtags.length) parts.push(entry.hashtags.join(' '));
  return parts.join('\n\n');
};

// -> an error message, or '' when the post can be made.
export const checkMake = ({ entry, accountId, files = [] }) => {
  if (!accountId) return 'Choose the account to post from.';
  if (!draftCaption(entry).trim() && !entryHasMedia(entry) && !(files && files.length)) return 'This entry has no text or picture yet. Add some, or upload a picture.';
  if (needsPicture(entry) && !(files && files.length)) return 'Instagram needs a picture. Upload one to make this post.';
  return '';
};

export const POST_STATUS_LABEL = { draft: 'Draft', scheduled: 'Scheduled', published: 'Published', failed: 'Failed', publishing: 'Publishing' };
export const postLabel = (post) => (post && POST_STATUS_LABEL[post.status]) || (post && post.status) || 'Draft';
