import { useGetHeldPostsQuery } from '../../../store/api/assetReviewApi';
import AssetReview from '../../common/AssetReview';

// Scheduled posts whose pictures may not go out yet, and posts already moved back to drafts for that reason.
export default function HeldPosts({ organizationId }) {
  const { data: posts = [], isError } = useGetHeldPostsQuery(organizationId, { skip: !organizationId });
  if (isError) return <p className="mb-4 text-sm text-gray-500">Held posts could not be loaded.</p>;
  if (!posts.length) return null;
  return (
    <section aria-label="Posts waiting on an image check" className="mb-6 rounded-2xl border border-amber-300 bg-amber-50 p-4">
      <h2 className="text-sm font-semibold text-ink-900">{posts.length === 1 ? '1 post is waiting' : `${posts.length} posts are waiting`} on an image check</h2>
      <ul className="mt-2 space-y-3">
        {posts.map((p) => (
          <li key={p.postId} className="rounded-xl bg-white p-3">
            <p className="text-sm text-ink-900">{p.caption || 'No caption'}</p>
            <p className="text-xs text-gray-500">
              {p.platform} · {p.status === 'scheduled' ? `Scheduled for ${new Date(p.scheduledAt).toLocaleString()}. It will not go out unless its images are cleared.` : 'Back in drafts. Give it a new time when its images are cleared.'}
            </p>
            {p.blocked.length === 0 && <p className="mt-1 text-xs text-green-800">Images are cleared. Choose a new time.</p>}
            {p.blocked.some((b) => b.state === 'changed') && <p className="mt-1 text-xs text-amber-800">An image changed after this post was made. Create the post again.</p>}
            {p.sources.map((s) => <AssetReview key={`${s.sourceType}-${s.sourceId}`} organizationId={organizationId} {...s} />)}
          </li>
        ))}
      </ul>
    </section>
  );
}
