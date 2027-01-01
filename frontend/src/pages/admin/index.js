import Link from 'next/link';
import PageHeader from '../../components/common/PageHeader';
import AdminShell from '../../components/admin/AdminShell';
import { visibleSections } from '../../utils/admin';

export default function AdminOverviewPage() {
  return (
    <AdminShell section="overview">
      {(admin) => (
        <>
          <PageHeader title="Overview" description="What your role can open. Business figures arrive on this page in Phase 8." />
          <div className="grid gap-3 sm:grid-cols-2">
            {visibleSections(admin.permissions).filter((s) => s.key !== 'overview').map((s) => (
              <Link key={s.key} href={s.href} className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm transition hover:border-primary-300">
                <p className="font-display text-base font-semibold text-ink-900">{s.label}</p>
                <p className="mt-1 text-sm text-gray-500">{s.phase ? `Arrives in Phase ${s.phase}` : 'Available now'}</p>
              </Link>
            ))}
          </div>
        </>
      )}
    </AdminShell>
  );
}
