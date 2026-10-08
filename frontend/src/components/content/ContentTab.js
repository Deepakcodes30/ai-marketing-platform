import Link from 'next/link';
import { useSelector } from 'react-redux';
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
      <h1 className="font-display text-2xl font-bold text-ink-900">{cfg.title}</h1>
      <p className="mt-1 text-sm text-gray-500">{cfg.intro}</p>
      <div className="mt-5" id="content-list">
        {posts.isLoading ? <div className="animate-pulse space-y-2.5" role="status" aria-label="Loading">{[0, 1, 2].map((i) => <div key={i} className="h-16 rounded-xl bg-gray-100" />)}</div>
          : posts.isError ? <p className="text-sm text-gray-500">This could not be loaded. <button type="button" onClick={() => posts.refetch()} className="font-medium text-primary-600 hover:underline">Try again</button></p>
            : list.length === 0 ? <p className="text-sm text-gray-400">{cfg.empty}</p>
              : <PostList posts={list} organizationId={organizationId} actions={tab !== 'published'} />}
      </div>
      {tab === 'published' && <p className="mt-6 text-sm text-gray-500">Posts you published elsewhere are under <Link href="/past-posts" className="font-medium text-primary-600 hover:underline">Past posts</Link>.</p>}
    </AppLayout>
  );
}
