import AppLayout from '../layout/AppLayout';
import Spinner from '../common/Spinner';
import PageHeader from '../common/PageHeader';
import { useAuthGuard } from '../../hooks/useAuthGuard';
import { useWorkspaceGuard } from '../../hooks/useWorkspaceGuard';

// The frame every Analytics page shares: guards and the standard page header. Each block inside owns its own loading, error and empty state.
export default function AnalyticsPage({ title, intro, primary, secondary, children }) {
  const { isLoading: authLoading } = useAuthGuard();
  const { isLoading: workspaceLoading } = useWorkspaceGuard();
  if (authLoading || workspaceLoading) return <div className="flex min-h-screen items-center justify-center bg-gray-50"><Spinner /></div>;
  return (
    <AppLayout>
      <PageHeader title={title} description={intro} primary={primary} secondary={secondary} />
      <div className="max-w-5xl">{children}</div>
    </AppLayout>
  );
}

export function Tiles({ tiles, id }) {
  return (
    <dl id={id} className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      {tiles.map((t) => (
        <div key={t.key} data-tile={t.key} className="rounded-xl border border-gray-100 bg-white p-4">
          <dt className="text-xs uppercase tracking-wide text-gray-400">{t.label}</dt>
          <dd className="mt-1 font-display text-xl font-semibold text-ink-900">{t.value === null ? <span className="text-sm font-normal text-gray-400">Not yet</span> : t.value}</dd>
        </div>
      ))}
    </dl>
  );
}
