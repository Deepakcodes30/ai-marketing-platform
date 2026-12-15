import Link from 'next/link';
import { useSelector } from 'react-redux';
import PageHeader from '../common/PageHeader';
import { Skeleton, EmptyState, ErrorState } from '../common/states';
import AppLayout from '../layout/AppLayout';
import Spinner from '../common/Spinner';
import { useAuthGuard } from '../../hooks/useAuthGuard';
import { useWorkspaceGuard } from '../../hooks/useWorkspaceGuard';
import { useGetSocialPostsQuery } from '../../store/api/socialPostApi';
import { useGetReadyBatchItemsQuery } from '../../store/api/contentBatchApi';
import { groupPosts } from '../../utils/content';
import PostList from './PostList';

// Posts the batch generator has made that wait for a person to approve them. They are not scheduled posts yet, so they are listed here, with a link to the batch where they are reviewed and approved.
function BatchReady({ items }) {
  if (!items.length) return null;
  return (
    <div id="batch-ready" className="mb-6">
      <p className="mb-2 text-sm font-medium text-ink-900">Made by your batches, waiting for you ({items.length})</p>
      <div className="flex flex-col gap-2">
        {items.map((it) => {
          const img = it.creative?.imageUrl || it.carousel?.coverImageUrl; const caption = it.captions?.[0]?.text;
          return (
            <div key={it.id} data-batch-ready={it.id} className="flex items-center gap-3 rounded-xl bg-white p-3 shadow-sm">
              {img ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={img} alt="" className="h-14 w-14 shrink-0 rounded-lg object-cover" /> : <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-lg bg-gray-100 text-[10px] text-gray-400">{it.video ? 'Video' : 'No image'}</div>}
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-ink-900">{it.calendarEntry?.topic || 'Untitled'}</p>
                <p className="truncate text-xs text-gray-400">{it.calendarEntry?.scheduledDate} · {[...new Set((it.captions || []).map((c) => c.platform))].join(' + ') || it.calendarEntry?.platform}</p>
                {caption && <p className="mt-0.5 line-clamp-1 text-xs text-gray-500">{caption}</p>}
              </div>
              <Link href={`/content/library?type=batches&batch=${it.batch?.id}`} className="shrink-0 rounded-lg border border-primary-200 px-3 py-1.5 text-xs font-medium text-primary-600 hover:bg-primary-50">Review &amp; approve</Link>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// Drafts, Scheduled and Published are the same page with a different slice of the posts.
const TABS = {
  drafts: { title: 'Drafts', pick: (g) => g.drafts, empty: 'Nothing is waiting. Posts you write, and posts your batches make, show up here until they are approved and scheduled.', intro: 'Posts waiting for approval, and posts that failed to publish.' },
  scheduled: { title: 'Scheduled', pick: (g) => g.scheduled, empty: 'No posts are scheduled. Approve a draft or schedule a post and it will appear here.', intro: 'Approved posts, in the order they will go out.' },
  published: { title: 'Published', pick: (g) => g.published, empty: 'Nothing has been published from here yet.', intro: 'Posts this app published, newest first.' },
};

export default function ContentTab({ tab }) {
  const cfg = TABS[tab];
  const { isLoading: authLoading } = useAuthGuard();
  const { isLoading: workspaceLoading } = useWorkspaceGuard();
  const organizationId = useSelector((state) => state.workspace.activeOrganizationId);
  const posts = useGetSocialPostsQuery(organizationId, { skip: !organizationId });
  const batchReady = useGetReadyBatchItemsQuery(organizationId, { skip: !organizationId || tab !== 'drafts' });
  const readyItems = tab === 'drafts' ? (batchReady.data?.items || []) : [];
  if (authLoading || workspaceLoading) return <div className="flex min-h-screen items-center justify-center bg-gray-50"><Spinner /></div>;
  const list = cfg.pick(groupPosts(posts.data?.posts));
  return (
    <AppLayout>
      <PageHeader title={cfg.title} description={cfg.intro} />
      <div id="content-list">
        {posts.isLoading ? <Skeleton lines={3} />
          : posts.isError ? <ErrorState error={posts.error} onRetry={() => posts.refetch()} />
            : (
              <>
                <BatchReady items={readyItems} />
                {list.length === 0 ? (readyItems.length === 0 && <EmptyState action={{ label: 'Create content', href: '/content/create' }}>{cfg.empty}</EmptyState>)
                  : <PostList posts={list} organizationId={organizationId} actions={tab !== 'published'} />}
              </>
            )}
      </div>
      {tab === 'published' && <p className="mt-6 text-sm text-gray-500">Posts you published elsewhere are under <Link href="/content/library?type=past-posts" className="font-medium text-primary-600 hover:underline">Past posts</Link>.</p>}
    </AppLayout>
  );
}
