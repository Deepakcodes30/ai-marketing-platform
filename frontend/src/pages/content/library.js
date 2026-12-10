import { useRouter } from 'next/router';
import { Plus } from 'lucide-react';
import AppLayout from '../../components/layout/AppLayout';
import PageHeader from '../../components/common/PageHeader';
import Spinner from '../../components/common/Spinner';
import ViewChips from '../../components/common/ViewChips';
import { useAuthGuard } from '../../hooks/useAuthGuard';
import { useWorkspaceGuard } from '../../hooks/useWorkspaceGuard';
import { LIBRARY_KINDS, libraryKind, libraryHref } from '../../utils/library';
import PostsPanel from '../../components/content/library/PostsPanel';
import HooksPanel from '../../components/content/library/HooksPanel';
import CaptionsPanel from '../../components/content/library/CaptionsPanel';
import ScriptsPanel from '../../components/content/library/ScriptsPanel';
import CarouselsPanel from '../../components/content/library/CarouselsPanel';
import VideosPanel from '../../components/content/library/VideosPanel';
import ImagesPanel from '../../components/content/library/ImagesPanel';
import BatchesPanel from '../../components/content/library/BatchesPanel';
import PastPostsPanel from '../../components/content/library/PastPostsPanel';

const PANELS = { posts: PostsPanel, hooks: HooksPanel, captions: CaptionsPanel, scripts: ScriptsPanel, carousels: CarouselsPanel, videos: VideosPanel, images: ImagesPanel, batches: BatchesPanel, 'past-posts': PastPostsPanel };

// Everything you have made and saved, in one place. One kind at a time (?type=): posts to approve and schedule, hooks, captions, scripts, carousels, videos,
// product images, batches and posts made outside the app. Each kind is the page it used to be (generate more, edit, delete), so nothing saved was left behind.
export default function ContentLibraryPage() {
  const { isLoading: authLoading } = useAuthGuard();
  const { isLoading: workspaceLoading } = useWorkspaceGuard();
  const router = useRouter();
  if (authLoading || workspaceLoading || !router.isReady) return <div className="flex min-h-screen items-center justify-center bg-gray-50"><Spinner /></div>;
  const kind = libraryKind(router.query.type);
  const Panel = PANELS[kind.key];
  return (
    <AppLayout>
      <PageHeader title="Library" description="Everything you have made and saved: posts, hooks, captions, scripts, carousels, videos, images and batches." primary={{ label: 'Create content', href: '/content/create', icon: Plus }} />
      <ViewChips label="Library types" items={LIBRARY_KINDS} current={kind.key} hrefFor={(k) => libraryHref(k.key)} />
      <div id="library-panel" data-library-kind={kind.key}><Panel key={kind.key} /></div>
    </AppLayout>
  );
}
