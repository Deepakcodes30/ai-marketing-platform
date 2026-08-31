import { useState } from 'react';
import { useSelector } from 'react-redux';
import {
  useGetSocialPostsQuery,
  useCreateSocialPostMutation,
  useUpdateSocialPostMutation,
  useApproveSocialPostMutation,
  useRejectSocialPostMutation,
  usePublishSocialPostNowMutation,
  useDeleteSocialPostMutation,
} from '../../store/api/socialPostApi';
import { useGetSocialAccountsQuery } from '../../store/api/socialAccountApi';
import { useGetCreativesQuery } from '../../store/api/creativeApi';
import { useGetCarouselsQuery } from '../../store/api/carouselApi';
import { useGetVideosQuery } from '../../store/api/videoApi';
import { useGetCaptionsQuery } from '../../store/api/captionApi';
import AppLayout from '../../components/layout/AppLayout';
import TextArea from '../../components/common/TextArea';
import SelectField from '../../components/common/SelectField';
import Button from '../../components/common/Button';
import FormError from '../../components/common/FormError';
import Notice from '../../components/common/Notice';
import Spinner from '../../components/common/Spinner';
import { useAuthGuard } from '../../hooks/useAuthGuard';
import { useWorkspaceGuard } from '../../hooks/useWorkspaceGuard';

const MAX_CAROUSEL_ITEMS = 10;
const STATUS_STYLES = {
  draft: 'bg-gray-100 text-gray-500',
  scheduled: 'bg-amber-50 text-amber-700',
  published: 'bg-emerald-50 text-emerald-700',
  failed: 'bg-danger-50 text-danger-600',
};
const APPROVAL_STYLES = {
  pending: 'bg-gray-100 text-gray-500',
  approved: 'bg-primary-50 text-primary-600',
  rejected: 'bg-danger-50 text-danger-500',
};

function formatDate(iso) {
  if (!iso) return null;
  return new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

// A real file picker + ordered previews + reorder/remove, since a
// carousel's slide order matters and a plain multi-select input gives no
// way to fix a wrong order after the fact.
function MediaPicker({ files, setFiles, isInstagram }) {
  const hasVideo = files.some((f) => f.type.startsWith('video/'));

  const handleFileChange = (e) => {
    const newFiles = Array.from(e.target.files || []);
    if (newFiles.length === 0) return;

    const newHasVideo = newFiles.some((f) => f.type.startsWith('video/'));
    if (newHasVideo && (newFiles.length > 1 || files.length > 0)) {
      // eslint-disable-next-line no-alert
      alert('Only one video can be attached per post - remove existing files first, or choose images instead for a carousel.');
      return;
    }
    if (hasVideo) {
      // eslint-disable-next-line no-alert
      alert('A video is already selected - remove it first to add images.');
      return;
    }

    setFiles((prev) => [...prev, ...newFiles].slice(0, MAX_CAROUSEL_ITEMS));
    e.target.value = '';
  };

  const moveFile = (index, direction) => {
    setFiles((prev) => {
      const next = [...prev];
      const target = index + direction;
      if (target < 0 || target >= next.length) return prev;
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  };

  const removeFile = (index) => {
    setFiles((prev) => prev.filter((_, i) => i !== index));
  };

  return (
    <div>
      <label className="mb-1 block text-sm font-medium text-gray-700">
        {isInstagram ? 'Media (required for Instagram)' : 'Media (optional)'}
      </label>
      <p className="mb-2 text-xs text-gray-400">
        Upload one video (for a Reel) or up to {MAX_CAROUSEL_ITEMS} images in sequence (for a carousel).
      </p>
      <input
        type="file"
        accept="image/png,image/jpeg,image/webp,video/mp4,video/quicktime,video/webm"
        multiple
        onChange={handleFileChange}
        className="text-sm text-gray-500"
      />

      {files.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-3">
          {files.map((file, i) => (
            <div key={`${file.name}-${i}`} className="relative rounded-lg bg-gray-50 p-2">
              <span className="absolute -left-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-primary-500 text-xs font-semibold text-white">
                {i + 1}
              </span>
              {file.type.startsWith('video/') ? (
                // eslint-disable-next-line jsx-a11y/media-has-caption
                <video src={URL.createObjectURL(file)} className="h-20 w-20 rounded object-cover" muted />
              ) : (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={URL.createObjectURL(file)} alt="" className="h-20 w-20 rounded object-cover" />
              )}
              <div className="mt-1 flex justify-center gap-1">
                <button type="button" onClick={() => moveFile(i, -1)} disabled={i === 0} className="text-xs text-gray-400 hover:text-primary-600 disabled:opacity-20">
                  ‹
                </button>
                <button type="button" onClick={() => removeFile(i)} className="text-xs text-danger-500 hover:underline">
                  ×
                </button>
                <button
                  type="button"
                  onClick={() => moveFile(i, 1)}
                  disabled={i === files.length - 1}
                  className="text-xs text-gray-400 hover:text-primary-600 disabled:opacity-20"
                >
                  ›
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function PostCard({ post, organizationId }) {
  const [editing, setEditing] = useState(false);
  const [caption, setCaption] = useState(post.caption || '');
  const [scheduledAt, setScheduledAt] = useState(post.scheduledAt ? post.scheduledAt.slice(0, 16) : '');
  const [newFiles, setNewFiles] = useState([]);

  const [update, { isLoading: updating }] = useUpdateSocialPostMutation();
  const [approve, { isLoading: approving }] = useApproveSocialPostMutation();
  const [reject, { isLoading: rejecting }] = useRejectSocialPostMutation();
  const [publishNow, { isLoading: publishing, error: publishError }] = usePublishSocialPostNowMutation();
  const [deletePost, { isLoading: deleting }] = useDeleteSocialPostMutation();

  const canEdit = post.status !== 'published';

  const handleSave = async () => {
    const formData = new FormData();
    formData.append('caption', caption);
    formData.append('scheduledAt', scheduledAt ? new Date(scheduledAt).toISOString() : '');
    newFiles.forEach((f) => formData.append('media', f));
    await update({ organizationId, postId: post.id, formData });
    setEditing(false);
    setNewFiles([]);
  };

  return (
    <div className="rounded-2xl bg-white p-4 shadow-sm">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <span className="rounded-full bg-primary-50 px-2 py-0.5 text-xs font-medium text-primary-600">
          {post.socialAccount?.accountName || post.platform}
        </span>
        <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_STYLES[post.status]}`}>{post.status}</span>
        <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${APPROVAL_STYLES[post.approvalStatus]}`}>
          {post.approvalStatus}
        </span>
        {post.scheduledAt && <span className="text-xs text-gray-400">{formatDate(post.scheduledAt)}</span>}
      </div>

      {editing ? (
        <div className="flex flex-col gap-2">
          <textarea
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
            rows={3}
            className="w-full rounded-md border border-gray-300 p-2 text-sm outline-none focus:ring-2 focus:ring-primary-400"
          />
          <input
            type="datetime-local"
            value={scheduledAt}
            onChange={(e) => setScheduledAt(e.target.value)}
            className="w-56 rounded-md border border-gray-300 p-2 text-sm outline-none focus:ring-2 focus:ring-primary-400"
          />
          <MediaPicker files={newFiles} setFiles={setNewFiles} isInstagram={post.platform === 'instagram'} />
          <p className="text-xs text-gray-400">Leave media empty to keep the existing {post.mediaUrls?.length || 0} file(s).</p>
          <div className="flex gap-2">
            <Button type="button" onClick={handleSave} isLoading={updating} className="text-xs">
              Save
            </Button>
            <button type="button" onClick={() => setEditing(false)} className="text-xs text-gray-400 hover:text-gray-600">
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <p className="whitespace-pre-wrap text-sm text-gray-700">{post.caption}</p>
      )}

      {post.mediaUrls?.length > 0 && (
        <div className="mt-2 flex gap-1.5">
          {post.mediaUrls.map((url, i) =>
            post.mediaType === 'video' ? (
              // eslint-disable-next-line jsx-a11y/media-has-caption
              <video key={i} src={url} className="h-20 w-20 rounded-lg object-cover" controls />
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img key={i} src={url} alt="" className="h-20 w-20 rounded-lg object-cover" />
            )
          )}
        </div>
      )}

      {post.status === 'failed' && post.errorMessage && <p className="mt-2 text-xs text-danger-500">{post.errorMessage}</p>}
      <FormError message={publishError?.data?.message} />

      {!editing && canEdit && (
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" onClick={() => setEditing(true)} className="text-xs text-gray-400 hover:text-primary-600">
            Edit
          </button>
          {post.approvalStatus !== 'approved' && (
            <button type="button" onClick={() => approve({ organizationId, postId: post.id })} disabled={approving} className="text-xs font-medium text-primary-600 hover:underline">
              Approve
            </button>
          )}
          {post.approvalStatus !== 'rejected' && (
            <button type="button" onClick={() => reject({ organizationId, postId: post.id })} disabled={rejecting} className="text-xs font-medium text-danger-500 hover:underline">
              Reject
            </button>
          )}
          {post.approvalStatus === 'approved' && (
            <button type="button" onClick={() => publishNow({ organizationId, postId: post.id })} disabled={publishing} className="text-xs font-medium text-emerald-600 hover:underline">
              Publish now
            </button>
          )}
          <button type="button" onClick={() => deletePost({ organizationId, postId: post.id })} disabled={deleting} className="ml-auto text-xs text-gray-400 hover:text-danger-500">
            Delete
          </button>
        </div>
      )}
    </div>
  );
}

// Picks an existing AI-generated Creative/Carousel/Video instead of a
// fresh upload - the whole point being that Creative Studio's output
// shouldn't need downloading and re-uploading just to post it.
function ExistingMediaPicker({ organizationId, sourceType, setSourceType, sourceId, setSourceId }) {
  const { data: creativesData } = useGetCreativesQuery(organizationId, { skip: sourceType !== 'creative' });
  const { data: carouselsData } = useGetCarouselsQuery(organizationId, { skip: sourceType !== 'carousel' });
  const { data: videosData } = useGetVideosQuery(organizationId, { skip: sourceType !== 'video' });

  const items =
    sourceType === 'creative'
      ? (creativesData?.creatives || []).filter((c) => c.status === 'completed')
      : sourceType === 'carousel'
        ? (carouselsData?.carousels || []).filter((c) => c.status === 'completed')
        : sourceType === 'video'
          ? (videosData?.videos || []).filter((v) => v.status === 'completed')
          : [];

  const thumbnailFor = (item) =>
    sourceType === 'creative' ? item.imageUrl : sourceType === 'carousel' ? item.coverImageUrl : null;
  const labelFor = (item) => item.prompt || item.topic || `#${item.id}`;

  return (
    <div className="rounded-xl bg-gray-50 p-4">
      <div className="flex gap-2">
        {['creative', 'carousel', 'video'].map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => {
              setSourceType(t);
              setSourceId('');
            }}
            className={`rounded-full px-3 py-1 text-xs font-medium capitalize transition ${sourceType === t ? 'bg-primary-500 text-white' : 'bg-white text-gray-500'}`}
          >
            {t}
          </button>
        ))}
      </div>

      {items.length === 0 ? (
        <p className="mt-3 text-xs text-gray-400">No completed {sourceType}s yet.</p>
      ) : (
        <div className="mt-3 flex flex-wrap gap-2">
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setSourceId(String(item.id))}
              className={`flex flex-col items-center gap-1 rounded-lg p-1.5 ${String(item.id) === sourceId ? 'ring-2 ring-primary-500' : 'ring-1 ring-gray-200'}`}
            >
              {thumbnailFor(item) ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={thumbnailFor(item)} alt="" className="h-16 w-16 rounded object-cover" />
              ) : (
                <div className="flex h-16 w-16 items-center justify-center rounded bg-gray-200 text-2xl">🎬</div>
              )}
              <span className="max-w-[70px] truncate text-[10px] text-gray-500">{labelFor(item)}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export default function SchedulerPage() {
  const { isLoading: authLoading } = useAuthGuard();
  const { isLoading: workspaceLoading } = useWorkspaceGuard();
  const activeOrganizationId = useSelector((state) => state.workspace.activeOrganizationId);

  const [socialAccountId, setSocialAccountId] = useState('');
  const [caption, setCaption] = useState('');
  const [scheduledAt, setScheduledAt] = useState('');
  const [files, setFiles] = useState([]);
  const [mediaMode, setMediaMode] = useState('upload'); // 'upload' | 'existing'
  const [sourceType, setSourceType] = useState('creative');
  const [sourceId, setSourceId] = useState('');
  const [captionPickerId, setCaptionPickerId] = useState('');

  const { data: postsData, isLoading: postsLoading } = useGetSocialPostsQuery(activeOrganizationId, {
    skip: !activeOrganizationId,
  });
  const { data: accountsData } = useGetSocialAccountsQuery(activeOrganizationId, { skip: !activeOrganizationId });
  const { data: captionsData } = useGetCaptionsQuery(activeOrganizationId, { skip: !activeOrganizationId });
  const [createPost, { isLoading: creating, error: createError }] = useCreateSocialPostMutation();

  if (authLoading || workspaceLoading || postsLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50">
        <Spinner />
      </div>
    );
  }

  const posts = postsData?.posts || [];
  const accounts = (accountsData?.accounts || []).filter((a) => a.status === 'connected');
  const selectedAccount = accounts.find((a) => String(a.id) === socialAccountId);
  const matchingCaptions = (captionsData?.captions || []).filter((c) => c.platform === selectedAccount?.platform);

  const handleCreate = async (e) => {
    e.preventDefault();
    const formData = new FormData();
    formData.append('socialAccountId', socialAccountId);
    formData.append('caption', caption);
    if (scheduledAt) formData.append('scheduledAt', new Date(scheduledAt).toISOString());

    if (mediaMode === 'existing' && sourceId) {
      formData.append('sourceType', sourceType);
      formData.append('sourceId', sourceId);
    } else {
      files.forEach((f) => formData.append('media', f));
    }

    await createPost({ organizationId: activeOrganizationId, formData });
    setCaption('');
    setScheduledAt('');
    setFiles([]);
    setSourceId('');
    setCaptionPickerId('');
  };

  return (
    <AppLayout>
      <h1 className="font-display text-2xl font-bold text-ink-900">Social scheduler</h1>
      <p className="mt-1 text-base text-gray-500">Draft, approve, and schedule posts to your connected accounts.</p>
      <Notice message="Auto-publish checks every minute for posts that are both approved and past their scheduled time — an unapproved post never goes out automatically, no matter how overdue." />

      {accounts.length === 0 ? (
        <div className="mt-6 rounded-2xl bg-white p-6 shadow-sm">
          <p className="text-sm text-gray-500">
            No connected accounts yet — connect Facebook or Instagram first on the{' '}
            <a href="/social-accounts" className="font-medium text-primary-600 hover:underline">
              Connected Accounts
            </a>{' '}
            page.
          </p>
        </div>
      ) : (
        <div className="mt-6 rounded-2xl bg-white p-6 shadow-sm">
          <form onSubmit={handleCreate} className="flex flex-col gap-4">
            <div className="w-64">
              <SelectField
                id="socialAccountId"
                label="Post to"
                options={accounts.map((a) => `${a.platform === 'facebook' ? 'Facebook' : 'Instagram'} · ${a.accountName}`)}
                value={
                  selectedAccount
                    ? `${selectedAccount.platform === 'facebook' ? 'Facebook' : 'Instagram'} · ${selectedAccount.accountName}`
                    : ''
                }
                onChange={(e) => {
                  const match = accounts.find(
                    (a) => `${a.platform === 'facebook' ? 'Facebook' : 'Instagram'} · ${a.accountName}` === e.target.value
                  );
                  setSocialAccountId(match ? String(match.id) : '');
                }}
              />
            </div>

            {matchingCaptions.length > 0 && (
              <div className="w-72">
                <SelectField
                  id="captionPicker"
                  label="Use a saved caption (optional)"
                  options={['None', ...matchingCaptions.map((c) => c.topic || c.text.slice(0, 40))]}
                  value={captionPickerId ? matchingCaptions.find((c) => String(c.id) === captionPickerId)?.topic || '' : 'None'}
                  onChange={(e) => {
                    if (e.target.value === 'None') {
                      setCaptionPickerId('');
                      return;
                    }
                    const match = matchingCaptions.find((c) => (c.topic || c.text.slice(0, 40)) === e.target.value);
                    if (match) {
                      setCaptionPickerId(String(match.id));
                      const text = match.hashtags?.length ? `${match.text}\n\n${match.hashtags.join(' ')}` : match.text;
                      setCaption(text);
                    }
                  }}
                />
              </div>
            )}

            <TextArea id="caption" label="Caption" rows={3} value={caption} onChange={(e) => setCaption(e.target.value)} />

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setMediaMode('upload')}
                className={`rounded-full px-3 py-1.5 text-xs font-medium transition ${mediaMode === 'upload' ? 'bg-primary-500 text-white' : 'bg-gray-100 text-gray-500'}`}
              >
                Upload new files
              </button>
              <button
                type="button"
                onClick={() => setMediaMode('existing')}
                className={`rounded-full px-3 py-1.5 text-xs font-medium transition ${mediaMode === 'existing' ? 'bg-primary-500 text-white' : 'bg-gray-100 text-gray-500'}`}
              >
                Use existing content
              </button>
            </div>

            {mediaMode === 'upload' ? (
              <MediaPicker files={files} setFiles={setFiles} isInstagram={selectedAccount?.platform === 'instagram'} />
            ) : (
              <ExistingMediaPicker
                organizationId={activeOrganizationId}
                sourceType={sourceType}
                setSourceType={setSourceType}
                sourceId={sourceId}
                setSourceId={setSourceId}
              />
            )}

            <div className="w-64">
              <label htmlFor="scheduledAt" className="mb-1 block text-sm font-medium text-gray-700">
                Schedule for (optional — leave blank to save as a draft)
              </label>
              <input
                id="scheduledAt"
                type="datetime-local"
                value={scheduledAt}
                onChange={(e) => setScheduledAt(e.target.value)}
                className="w-full rounded-md border border-gray-300 p-2 text-sm outline-none focus:ring-2 focus:ring-primary-400"
              />
            </div>

            <FormError message={createError?.data?.message} />
            <Button type="submit" isLoading={creating} disabled={!socialAccountId} className="w-fit">
              {scheduledAt ? 'Schedule post' : 'Save as draft'}
            </Button>
          </form>
        </div>
      )}

      <div className="mt-8">
        <h2 className="mb-3 font-display text-lg font-semibold text-ink-900">Your posts</h2>
        {posts.length === 0 ? (
          <p className="text-sm text-gray-400">Nothing here yet.</p>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {posts.map((post) => (
              <PostCard key={post.id} post={post} organizationId={activeOrganizationId} />
            ))}
          </div>
        )}
      </div>
    </AppLayout>
  );
}
