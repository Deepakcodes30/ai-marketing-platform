import AppLayout from '../layout/AppLayout';
import Spinner from '../common/Spinner';
import Figures from '../common/Figures';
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

export function Tiles({ tiles, id }) { return <Figures items={tiles} id={id} />; }
