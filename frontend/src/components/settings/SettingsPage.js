import AppLayout from '../layout/AppLayout';
import PageHeader from '../common/PageHeader';
import Spinner from '../common/Spinner';
import { useAuthGuard } from '../../hooks/useAuthGuard';
import { useWorkspaceGuard } from '../../hooks/useWorkspaceGuard';

// The frame the Settings pages share: guards and the standard page header. Settings is configuration; each block inside owns its loading, error and empty state.
export default function SettingsPage({ title, intro, primary, secondary, children }) {
  const { isLoading: authLoading } = useAuthGuard();
  const { isLoading: workspaceLoading } = useWorkspaceGuard();
  if (authLoading || workspaceLoading) return <div className="flex min-h-screen items-center justify-center bg-gray-50"><Spinner /></div>;
  return (
    <AppLayout>
      <PageHeader title={title} description={intro} primary={primary} secondary={secondary} />
      <div className="max-w-3xl">{children}</div>
    </AppLayout>
  );
}
