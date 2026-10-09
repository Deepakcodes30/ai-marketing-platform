import { Plus } from 'lucide-react';
import AppLayout from '../layout/AppLayout';
import Spinner from '../common/Spinner';
import PageHeader from '../common/PageHeader';
import { useAuthGuard } from '../../hooks/useAuthGuard';
import { useWorkspaceGuard } from '../../hooks/useWorkspaceGuard';
import { createHref } from '../../utils/ads';

// The frame every Ads page shares: title, one-line purpose, and the single "Create campaign" button. `platform` is passed when the page has a Meta/Google switch.
export default function AdsPage({ title, intro, platform, children, switcher, hideCreate }) {
  const { isLoading: authLoading } = useAuthGuard();
  const { isLoading: workspaceLoading } = useWorkspaceGuard();
  if (authLoading || workspaceLoading) return <div className="flex min-h-screen items-center justify-center bg-gray-50"><Spinner /></div>;
  return (
    <AppLayout>
      <PageHeader title={title} description={intro} primary={hideCreate ? null : { label: 'Create campaign', href: createHref(platform), icon: Plus }} />
      {switcher && <div className="mb-5">{switcher}</div>}
      <div>{children}</div>
    </AppLayout>
  );
}
