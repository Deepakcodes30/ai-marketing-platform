import Link from 'next/link';
import { useRouter } from 'next/router';
import { useSelector } from 'react-redux';
import PageHeader from '../components/common/PageHeader';
import AppLayout from '../components/layout/AppLayout';
import Spinner from '../components/common/Spinner';
import ViewChips from '../components/common/ViewChips';
import BrandProfilePanel from '../components/settings/panels/BrandProfilePanel';
import ProductsPanel from '../components/settings/panels/ProductsPanel';
import PersonasPanel from '../components/settings/panels/PersonasPanel';
import CompetitorsPanel from '../components/settings/panels/CompetitorsPanel';
import CustomerLanguagePanel from '../components/settings/panels/CustomerLanguagePanel';
import BusinessBrainPanel from '../components/settings/panels/BusinessBrainPanel';
import { useAuthGuard } from '../hooks/useAuthGuard';
import { useWorkspaceGuard } from '../hooks/useWorkspaceGuard';
import { useGetBrandSetupStatusQuery } from '../store/api/brandSetupApi';
import { useGetBrandProfileQuery } from '../store/api/brandProfileApi';
import { useGetBusinessBrainVersionsQuery } from '../store/api/businessBrainApi';
import { buildHub, progressLine } from '../utils/brandHub';
import { BRAND_VIEWS, BRAND_BASE, settingsView, viewHref } from '../utils/settingsViews';

const DOT = { set: 'bg-emerald-500', empty: 'bg-gray-300', info: 'bg-primary-400', unknown: 'bg-gray-200' };

// Brand & Business: everything the AI knows about the business, in one place. Each row shows what is set and opens the existing page where it is edited.
// The AI reads all of it automatically (the Business Brain is built from these); nothing here is stored separately.
function BrandOverview() {
  const organizationId = useSelector((state) => state.workspace.activeOrganizationId);
  const skip = { skip: !organizationId };
  const setup = useGetBrandSetupStatusQuery(organizationId, skip);
  const profile = useGetBrandProfileQuery(organizationId, skip);
  const brain = useGetBusinessBrainVersionsQuery(organizationId, skip);
  const hub = buildHub({
    setup: setup.data ? setup.data.items || [] : null,
    profile: profile.data ? profile.data.brandProfile || null : undefined,
    brain: brain.data ? { latestVersion: brain.data.latestVersion, hasUnsavedChanges: brain.data.hasUnsavedChanges } : null,
  });
  const failed = [setup, profile, brain].filter((q) => q.isError && !q.isLoading);
  const loading = [setup, profile, brain].some((q) => q.isLoading);
  const line = progressLine(hub.progress);

  return (
    <>
      {line && <p id="progress" className="rounded-xl bg-gray-50 px-4 py-3 text-sm text-gray-600">{line}</p>}
      {failed.length > 0 && <p id="load-error" className="mt-4 text-sm text-gray-500">Some of this could not be loaded. <button type="button" onClick={() => failed.forEach((q) => q.refetch())} className="font-medium text-primary-600 hover:underline">Try again</button></p>}

      <div className="mt-6 flex flex-col gap-6">
        {hub.groups.map((g) => (
          <section key={g.key} id={g.key} aria-labelledby={`${g.key}-title`}>
            <h2 id={`${g.key}-title`} className="mb-2 font-display text-base font-semibold text-ink-900">{g.title}</h2>
            <ul className="divide-y divide-gray-100 overflow-hidden rounded-2xl border border-gray-200 bg-white">
              {g.rows.map((r) => (
                <li key={r.key} data-row={r.key} data-state={r.state}>
                  <Link href={r.href} className="flex items-center gap-3 px-4 py-3 hover:bg-gray-50">
                    <span aria-hidden className={`h-2 w-2 shrink-0 rounded-full ${DOT[r.state]}`} />
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium text-ink-900">{r.label}</span>
                      <span className="block truncate text-xs text-gray-500">{r.state === 'unknown' ? (loading ? 'Loading…' : '') : r.detail}</span>
                    </span>
                    {r.action && <span className="shrink-0 text-xs font-medium text-primary-600">{r.action}</span>}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
      <p className="mt-6 text-sm text-gray-500">Strategy, pillars and voice for content live in <Link href="/content/strategy" className="font-medium text-primary-600 hover:underline">Content</Link>. Your <Link href="/workspace" className="font-medium text-primary-600 hover:underline">businesses</Link> and <Link href="/settings/accounts?view=social" className="font-medium text-primary-600 hover:underline">connected accounts</Link> are also here in Settings.</p>
    </>
  );
}

// Brand & Business is one place for everything the AI knows about the business. The overview shows what is set; the other views are where each piece is edited.
export default function BrandAndBusinessPage() {
  const { isLoading: authLoading } = useAuthGuard();
  const { isLoading: workspaceLoading } = useWorkspaceGuard();
  const router = useRouter();
  const view = settingsView(BRAND_VIEWS, router.query.view);
  if (authLoading || workspaceLoading) return <div className="flex min-h-screen items-center justify-center bg-gray-50"><Spinner /></div>;
  const body = !router.isReady ? <div className="flex justify-center py-12"><Spinner /></div> : {
    overview: <BrandOverview />, brand: <BrandProfilePanel />, products: <ProductsPanel />, personas: <PersonasPanel />, competitors: <CompetitorsPanel />, language: <CustomerLanguagePanel />, brain: <BusinessBrainPanel />,
  }[view.key];
  return (
    <AppLayout>
      <PageHeader title="Brand & Business" description="What the AI knows about your business. You set it up once; every piece of content, plan and report uses it automatically." />
      <ViewChips label="Brand views" items={BRAND_VIEWS} current={view.key} hrefFor={(v) => viewHref(BRAND_BASE, v.key)} />
      <div id="brand-view" data-view={view.key} className="max-w-4xl">{body}</div>
    </AppLayout>
  );
}
