import { useEffect } from 'react';
import { useRouter } from 'next/router';
import Link from 'next/link';
import PageHeader from '../../components/common/PageHeader';
import AppLayout from '../../components/layout/AppLayout';
import Spinner from '../../components/common/Spinner';
import TypeStep from '../../components/content/create/TypeStep';
import IdeasPanel from '../../components/content/create/IdeasPanel';
import { useSelector } from 'react-redux';
import { useAuthGuard } from '../../hooks/useAuthGuard';
import { useWorkspaceGuard } from '../../hooks/useWorkspaceGuard';
import { typeFromQuery } from '../../utils/quickCreate';
import { createHref } from '../../utils/createContent';
import { typeForIdea, storeIdea } from '../../utils/ideas';

// "Create content": one question, what to make. The answer opens the matching tab of the Library (Posts, Carousels or Videos), which holds the full Create form
// (goal, what is being promoted, advanced settings, your own media) with what was made before listed under it. An old link with ?type= goes straight there.
export default function CreateContentPage() {
  const { isLoading: authLoading } = useAuthGuard();
  const { isLoading: workspaceLoading } = useWorkspaceGuard();
  const organizationId = useSelector((state) => state.workspace.activeOrganizationId);
  const router = useRouter();
  const preset = router.isReady ? typeFromQuery(router.query.type) : null;
  useEffect(() => { if (preset) router.replace(createHref(preset)); }, [preset]); // eslint-disable-line react-hooks/exhaustive-deps

  if (authLoading || workspaceLoading || !router.isReady || preset) return <div className="flex min-h-screen items-center justify-center bg-gray-50"><Spinner /></div>;

  const pick = (type) => router.push(createHref(type));
  // an idea from the Content Opportunity Engine goes to the form for its kind, where it fills in what the person would otherwise type
  const useIdea = (idea) => { storeIdea(idea); router.push(createHref(typeForIdea(idea))); };

  return (
    <AppLayout>
      <PageHeader title="Create content" description={<>Tell us what you want and why. Your brand, audience and past results are applied for you. <Link href="/strategy" className="font-medium text-primary-600 hover:underline">Review your strategy</Link>.</>} />
      <div className="max-w-3xl">
        <TypeStep onPick={pick} />
        <IdeasPanel organizationId={organizationId} onUse={useIdea} />
        <p className="mt-8 text-sm text-gray-500">Need a week of posts at once? <Link href="/content/library?type=batches" className="font-medium text-primary-600 hover:underline">Plan a week of content</Link>.</p>
      </div>
    </AppLayout>
  );
}
