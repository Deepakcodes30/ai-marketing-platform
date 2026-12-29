import Link from 'next/link';
import { useApproveSocialPostMutation, useRejectSocialPostMutation } from '../../store/api/socialPostApi';
import QualityBadge, { isBlocked } from './QualityBadge';
import { isAwaitingApproval, blockedByApproval, snippet } from '../../utils/content';

const STATUS = { draft: 'bg-gray-100 text-gray-600', scheduled: 'bg-amber-50 text-amber-700', published: 'bg-emerald-50 text-emerald-700', failed: 'bg-danger-50 text-danger-600' };
const when = (iso) => (iso ? new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : null);

// One row per post. Approve / reject use the same endpoints the Scheduler uses; everything else (edit, publish now, delete) stays in the Scheduler, one click away.
function Row({ post, organizationId, actions }) {
  const [approve, { isLoading: approving, error: approveError }] = useApproveSocialPostMutation();
  const [reject, { isLoading: rejecting, error: rejectError }] = useRejectSocialPostMutation();
  const busy = approving || rejecting;
  const quality = post.qualityStatus || null;
  const qualityBlocked = isBlocked(quality);
  const reasons = (post.generationProvenance && post.generationProvenance.quality && post.generationProvenance.quality.reasons) || [];
  const blocked = blockedByApproval(post);
  const needsApproval = isAwaitingApproval(post) || blocked;
  const date = post.status === 'published' ? when(post.publishedAt || post.scheduledAt) : when(post.scheduledAt);
  return (
    <li className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
      <div className="mb-1.5 flex flex-wrap items-center gap-2">
        <span className="rounded-full bg-primary-50 px-2 py-0.5 text-xs font-medium text-primary-600">{post.socialAccount?.accountName || post.platform}</span>
        <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATUS[post.status] || STATUS.draft}`}>{post.status}</span>
        {needsApproval && <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700">awaiting approval</span>}
        {post.approvalStatus === 'rejected' && <span className="rounded-full bg-danger-50 px-2 py-0.5 text-xs font-medium text-danger-500">rejected</span>}
        {date && <span className="text-xs text-gray-400">{date}</span>}
      </div>
      {quality && <div className="mb-1.5"><QualityBadge status={quality} reasons={reasons} /></div>}
      <p className="text-sm leading-relaxed text-ink-900">{snippet(post.caption) || <span className="text-gray-400">No caption</span>}</p>
      {blocked && <p className="mt-1.5 text-xs text-amber-700" data-blocked>It will not be published at its time until you approve it.</p>}
      {post.holdReason && post.status === 'draft' && <p className="mt-1.5 text-xs text-amber-700" role="status">Held: {post.holdReason} Choose a new time once it is fixed.</p>}
      {post.status === 'failed' && post.errorMessage && <p className="mt-1.5 text-xs text-danger-500">{post.errorMessage}</p>}
      {qualityBlocked && needsApproval && <p className="mt-1.5 text-xs text-danger-500" data-quality-blocked>It cannot be approved while it states something the business has not confirmed. Edit the caption to remove it.</p>}
      {(approveError || rejectError) && <p className="mt-1.5 text-xs text-danger-500" role="alert">{approveError?.data?.code === 'QUALITY_BLOCKED' ? approveError.data.message : 'That did not go through. Try again.'}</p>}
      {actions !== false && (
        <div className="mt-3 flex flex-wrap items-center gap-3 text-xs">
          {needsApproval && (
            <>
              <button type="button" disabled={busy || qualityBlocked} onClick={() => approve({ organizationId, postId: post.id })} className="rounded-lg bg-primary-500 px-3 py-1.5 font-medium text-white shadow-sm transition hover:bg-primary-600 disabled:opacity-50">{approving ? 'Approving…' : 'Approve'}</button>
              <button type="button" disabled={busy} onClick={() => reject({ organizationId, postId: post.id })} className="rounded-lg border border-gray-200 px-3 py-1.5 font-medium text-gray-600 hover:border-gray-300 disabled:opacity-50">{rejecting ? 'Rejecting…' : 'Reject'}</button>
            </>
          )}
          <Link href="/content/library?type=posts" className="font-medium text-primary-600 hover:underline">{post.status === 'published' ? 'View post' : 'Edit post'}</Link>
        </div>
      )}
    </li>
  );
}

export default function PostList({ posts, organizationId, actions }) {
  return <ul className="flex flex-col gap-2.5">{posts.map((p) => <Row key={p.id} post={p} organizationId={organizationId} actions={actions} />)}</ul>;
}
