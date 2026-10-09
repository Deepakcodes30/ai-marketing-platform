import Link from 'next/link';
import { Plus } from 'lucide-react';
import AppLayout from '../layout/AppLayout';
import Spinner from '../common/Spinner';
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
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-ink-900">{title}</h1>
          <p className="mt-1 text-sm text-gray-500">{intro}</p>
        </div>
        {!hideCreate && <Link href={createHref(platform)} className="inline-flex items-center gap-1.5 rounded-lg bg-primary-500 px-4 py-2 text-sm font-medium text-white hover:bg-primary-600"><Plus size={15} />Create campaign</Link>}
      </div>
      {switcher && <div className="mt-5">{switcher}</div>}
      <div className="mt-6">{children}</div>
    </AppLayout>
  );
}
