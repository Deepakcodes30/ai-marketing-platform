import { useSelector } from 'react-redux';
import Link from 'next/link';
import { Check, ArrowRight } from 'lucide-react';
import { useGetBrandSetupStatusQuery } from '../../store/api/brandSetupApi';
import AppLayout from '../../components/layout/AppLayout';
import Spinner from '../../components/common/Spinner';
import { useAuthGuard } from '../../hooks/useAuthGuard';
import { useWorkspaceGuard } from '../../hooks/useWorkspaceGuard';

export default function BrandSetupPage() {
  const { isLoading: authLoading } = useAuthGuard();
  const { isLoading: workspaceLoading } = useWorkspaceGuard();
  const activeOrganizationId = useSelector((state) => state.workspace.activeOrganizationId);

  const { data, isLoading } = useGetBrandSetupStatusQuery(activeOrganizationId, { skip: !activeOrganizationId });

  if (authLoading || workspaceLoading || isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50">
        <Spinner />
      </div>
    );
  }

  const items = data?.items || [];
  const completedCount = items.filter((i) => i.complete).length;

  return (
    <AppLayout>
      <h1 className="font-display text-2xl font-bold text-ink-900">Brand Setup</h1>
      <p className="mt-1 text-base text-gray-500">
        The real context that grounds everything the AI generates across this platform. Set these up once — you won't need to
        revisit most of them often.
      </p>

      <div className="mt-4 flex items-center gap-2">
        <div className="h-2 flex-1 overflow-hidden rounded-full bg-gray-100">
          <div className="h-full rounded-full bg-primary-500 transition-all" style={{ width: `${(completedCount / items.length) * 100}%` }} />
        </div>
        <span className="shrink-0 text-sm font-medium text-gray-500">{completedCount}/{items.length} done</span>
      </div>

      <div className="mt-6 flex flex-col gap-2">
        {items.map((item) => (
          <Link
            key={item.key}
            href={item.href}
            className="flex items-center justify-between rounded-xl bg-white p-4 shadow-sm transition hover:shadow-md"
          >
            <div className="flex items-center gap-3">
              <div
                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${
                  item.complete ? 'bg-emerald-100 text-emerald-600' : 'bg-gray-100 text-gray-400'
                }`}
              >
                {item.complete ? <Check size={16} /> : <span className="text-xs font-medium">{items.indexOf(item) + 1}</span>}
              </div>
              <div>
                <p className="text-sm font-medium text-ink-900">
                  {item.label}
                  {item.count != null && item.count > 0 && <span className="ml-1.5 text-xs text-gray-400">({item.count})</span>}
                </p>
                <p className="text-xs text-gray-400">{item.description}</p>
              </div>
            </div>
            <ArrowRight size={16} className="shrink-0 text-gray-300" />
          </Link>
        ))}
      </div>
    </AppLayout>
  );
}
