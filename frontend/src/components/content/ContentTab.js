import Link from 'next/link';
import { useSelector } from 'react-redux';
import PageHeader from '../common/PageHeader';
import { Skeleton, EmptyState, ErrorState } from '../common/states';
import AppLayout from '../layout/AppLayout';
import Spinner from '../common/Spinner';
import { useAuthGuard } from '../../hooks/useAuthGuard';
import { useWorkspaceGuard } from '../../hooks/useWorkspaceGuard';
import { useGetSocialPostsQuery } from '../../store/api/socialPostApi';
import { groupPosts } from '../../utils/content';
import PostList from './PostList';

// Drafts, Scheduled and Published are the same page with a different slice of the posts.
const TABS = {
  drafts: { title: 'Drafts', pick: (g) => g.drafts, empty: 'Nothing is waiting. New posts you generate or write will show up here until they are approved and scheduled.', intro: 'Posts waiting for approval, and posts that failed to publish.' },
  scheduled: { title: 'Scheduled', pick: (g) => g.scheduled, empty: 'No posts are scheduled. Approve a draft or schedule a post and it will appear here.', intro: 'Approved posts, in the order they will go out.' },
  published: { title: 'Published', pick: (g) => g.published, empty: 'Nothing has been published from here yet.', intro: 'Posts this app published, newest first.' },
};

export default function ContentTab({ tab }) {
  const cfg = TABS[tab];
  const { isLoading: authLoading } = useAuthGuard();
  const { isLoading: workspaceLoading } = useWorkspaceGuard();
  const organizationId = useSelector((state) => state.workspace.activeOrganizationId);
  const posts = useGetSocialPostsQuery(organizationId, { skip: !organizationId });
  if (authLoading || workspaceLoading) return <div className="flex min-h-screen items-center justify-center bg-gray-50"><Spinner /></div>;
  const list = cfg.pick(groupPosts(posts.data?.posts));
  return (
    <AppLayout>
      <PageHeader title={cfg.title} description={cfg.intro} />
      <div id="content-list">
        {posts.isLoading ? <Skeleton lines={3} />
          : posts.isError ? <ErrorState error={posts.error} onRetry={() => posts.refetch()} />
            : list.length === 0 ? <EmptyState action={{ label: 'Create content', href: '/content/create' }}>{cfg.empty}</EmptyState>
              : <PostList posts={list} organizationId={organizationId} actions={tab !== 'published'} />}
      </div>
      {tab === 'published' && <p className="mt-6 text-sm text-gray-500">Posts you published elsewhere are under <Link href="/content/library?type=past-posts" className="font-medium text-primary-600 hover:underline">Past posts</Link>.</p>}
    </AppLayout>
  );
}
