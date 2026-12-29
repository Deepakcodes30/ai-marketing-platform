// Moved here from its own page (/scheduler): the posts panel of Content > Library. The page body is unchanged apart from the page frame, so nothing it did is lost.
import { useState } from 'react';
import { useSelector } from 'react-redux';
import {
  useGetSocialPostsQuery,
  useUpdateSocialPostMutation,
  useApproveSocialPostMutation,
  useRejectSocialPostMutation,
  usePublishSocialPostNowMutation,
  useResolveSocialPostPublishMutation,
  useDeleteSocialPostMutation,
} from '../../../store/api/socialPostApi';
import Button from '../../common/Button';
import FormError from '../../common/FormError';
import Notice from '../../common/Notice';
import Spinner from '../../common/Spinner';
import CreateFlow from '../create/CreateFlow';
import JumpToList from '../create/JumpToList';
import HeldPosts from './HeldPosts';
import { MediaPicker } from '../create/MediaUpload';
import { MEDIA_MAX } from '../../../utils/createContent';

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

function PostCard({ post, organizationId }) {
  const [editing, setEditing] = useState(false);
  const [caption, setCaption] = useState(post.caption || '');
  const [scheduledAt, setScheduledAt] = useState(post.scheduledAt ? post.scheduledAt.slice(0, 16) : '');
  const [newFiles, setNewFiles] = useState([]);

  const [update, { isLoading: updating }] = useUpdateSocialPostMutation();
  const [approve, { isLoading: approving }] = useApproveSocialPostMutation();
  const [reject, { isLoading: rejecting }] = useRejectSocialPostMutation();
  const [publishNow, { isLoading: publishing, error: publishError }] = usePublishSocialPostNowMutation();
  const [resolvePublish, { isLoading: resolving, error: resolveError }] = useResolveSocialPostPublishMutation();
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
          <MediaPicker files={newFiles} setFiles={setNewFiles} id={`media-edit-${post.id}`} label={post.platform === 'instagram' ? 'Media (required for Instagram)' : 'Media (optional)'} hint={`Upload one video (for a Reel) or up to ${MEDIA_MAX} images in sequence (for a carousel).`} />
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

      {post.holdReason && post.status === 'draft' && <p className="mt-1.5 text-xs text-amber-700" role="status">Held: {post.holdReason} Choose a new time once it is fixed.</p>}
      {post.status === 'failed' && post.errorMessage && <p className="mt-2 text-xs text-danger-500">{post.errorMessage}</p>}
      <FormError message={publishError?.data?.message || resolveError?.data?.message} />

      {/* The platform gave no clear answer when this was published: it may be live. It is not posted again until this is settled (the app also checks by itself after a few minutes). */}
      {post.needsPublishCheck && (
        <div data-publish-check className="mt-3 rounded-lg bg-amber-50 p-3 text-xs text-amber-800">
          <p className="font-medium">We could not confirm whether this went out on {post.platform === 'facebook' ? 'Facebook' : 'Instagram'}.</p>
          <p className="mt-1">To avoid posting it twice, it will not be published again until this is settled. We check by ourselves a few minutes after the attempt. You can also look at your profile and tell us:</p>
          <div className="mt-2 flex flex-wrap gap-3">
            <button type="button" disabled={resolving} onClick={() => resolvePublish({ organizationId, postId: post.id, outcome: 'published' })} className="font-medium text-emerald-700 hover:underline">It is posted</button>
            <button type="button" disabled={resolving} onClick={() => resolvePublish({ organizationId, postId: post.id, outcome: 'not_published' })} className="font-medium text-primary-600 hover:underline">It is not posted</button>
          </div>
        </div>
      )}

      {!editing && canEdit && !post.needsPublishCheck && (
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" onClick={() => setEditing(true)} className="text-xs text-gray-400 hover:text-primary-600">
            Edit
          </button>
          {post.approvalStatus !== 'approved' && (
            <button type="button" onClick={() => approve({ organizationId, postId: post.id })} disabled={approving || post.qualityStatus === 'failed'} title={post.qualityStatus === 'failed' ? 'Edit the caption to remove the unverified claim first' : undefined} className="text-xs font-medium text-primary-600 hover:underline disabled:cursor-not-allowed disabled:opacity-50">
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

export default function PostsPanel() {
  const activeOrganizationId = useSelector((state) => state.workspace.activeOrganizationId);
  const { data: postsData, isLoading: postsLoading } = useGetSocialPostsQuery(activeOrganizationId, { skip: !activeOrganizationId });
  const posts = postsData?.posts || [];
  const awaiting = posts.filter((p) => p.status !== 'published' && p.approvalStatus === 'pending').length;

  return (
    <>
      <p data-panel-intro className="text-sm text-gray-500">Create a post, then approve and schedule it to your connected accounts.</p>
      <JumpToList href="#your-posts" label="Your posts" count={posts.length} note={awaiting ? `${awaiting} awaiting approval` : ''} />
      <Notice message="Auto-publish checks every minute for posts that are both approved and past their scheduled time — an unapproved post never goes out automatically, no matter how overdue." />

      <HeldPosts organizationId={activeOrganizationId} />

      <div className="mt-6 rounded-2xl bg-white p-6 shadow-sm">
        <CreateFlow type="post" />
      </div>

      <div className="mt-8">
        <h2 id="your-posts" className="mb-3 scroll-mt-20 font-display text-lg font-semibold text-ink-900">Your posts</h2>
        {postsLoading ? <div className="flex justify-center py-8"><Spinner /></div> : posts.length === 0 ? (
          <p className="text-sm text-gray-400">Nothing here yet.</p>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {posts.map((post) => (
              <PostCard key={post.id} post={post} organizationId={activeOrganizationId} />
            ))}
          </div>
        )}
      </div>
    </>
  );
}
