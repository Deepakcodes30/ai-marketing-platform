import { useRouter } from 'next/router';
import Link from 'next/link';
import { useSelector, useDispatch } from 'react-redux';
import { logout as logoutAction } from '../../store/slices/authSlice';
import { clearActiveOrganization } from '../../store/slices/workspaceSlice';
import { useLogoutMutation } from '../../store/api/authApi';
import { useGetHomeSummaryQuery } from '../../store/api/homeDashboardApi';
import WorkspaceSwitcher from './WorkspaceSwitcher';

// Fixed, non-collapsing sidebar. Workspace switching lives in the dropdown
// up top now, not as a nav item — so it's not in this list. Grouped by the
// actual phase structure of the roadmap, so the dependency chain between
// sections (e.g. Content Pillars -> Content Strategy -> Content Calendar)
// is visible from the nav itself, not just inferred.
const NAV_GROUPS = [
  {
    label: null,
    items: [{ href: '/dashboard', label: 'Dashboard' }],
  },
  {
    label: 'Foundation',
    items: [
      { href: '/brand', label: 'Brand' },
      { href: '/products', label: 'Products' },
    ],
  },
  {
    label: 'Market Intelligence',
    items: [
      { href: '/business-brain', label: 'Business Brain' },
      { href: '/competitors', label: 'Competitors' },
      { href: '/personas', label: 'Personas' },
      { href: '/customer-language', label: 'Customer Language' },
    ],
  },
  {
    label: 'Marketing Strategy',
    items: [
      { href: '/marketing-audit', label: 'Marketing Audit' },
      { href: '/marketing-strategy', label: 'Marketing Strategy' },
      { href: '/marketing-goals', label: 'Marketing Goals' },
    ],
  },
  {
    label: 'Content Strategy',
    items: [
      { href: '/content-pillars', label: 'Content Pillars' },
      { href: '/content-strategy', label: 'Content Strategy' },
      { href: '/content-calendar', label: 'Content Calendar' },
    ],
  },
  {
    label: 'Copywriter',
    items: [
      { href: '/brand-voice', label: 'Brand Voice' },
      { href: '/hooks', label: 'Hooks' },
      { href: '/captions', label: 'Captions' },
      { href: '/scripts', label: 'Scripts' },
      { href: '/ad-copy', label: 'Ad Copy' },
    ],
  },
  {
    label: 'Creative Studio',
    items: [
      { href: '/creatives', label: 'Creatives' },
      { href: '/carousels', label: 'Carousels' },
      { href: '/videos', label: 'Videos' },
    ],
  },
  {
    label: 'Social Media',
    items: [
      { href: '/social-accounts', label: 'Connected Accounts' },
      { href: '/scheduler', label: 'Scheduler' },
      { href: '/inbox', label: 'Inbox' },
    ],
  },
  {
    label: 'Meta Ads',
    items: [
      { href: '/meta-ads', label: 'Campaigns' },
      { href: '/campaign-planner', label: 'AI Campaign Planner' },
      { href: '/campaign-builder', label: 'AI Campaign Builder' },
      { href: '/creative-intelligence', label: 'Creative Intelligence' },
      { href: '/creative-dna', label: 'Creative DNA' },
      { href: '/optimization', label: 'Automated Optimization' },
    ],
  },
  {
    label: 'Analytics',
    items: [
      { href: '/marketing-dashboard', label: 'Marketing Dashboard' },
      { href: '/weekly-reports', label: 'AI Weekly Report' },
      { href: '/health-score', label: 'Marketing Health Score' },
    ],
  },
  {
    label: 'Account',
    items: [{ href: '/profile', label: 'Profile' }],
  },
];

export default function AppLayout({ children, user }) {
  const router = useRouter();
  const dispatch = useDispatch();
  const [logoutRequest] = useLogoutMutation();
  const activeOrganizationId = useSelector((state) => state.workspace.activeOrganizationId);
  // Powers the urgent-item badge on Inbox - reuses the same summary the
  // dashboard shows, so there's no separate polling logic to maintain.
  const { data: summaryData } = useGetHomeSummaryQuery(activeOrganizationId, { skip: !activeOrganizationId, pollingInterval: 60000 });
  const urgentInboxCount =
    (summaryData?.summary?.needsAttention?.escalatedComplaintCount || 0) + (summaryData?.summary?.needsAttention?.unreadInboxCount || 0);

  const handleLogout = async () => {
    await logoutRequest();
    dispatch(logoutAction());
    dispatch(clearActiveOrganization());
    router.push('/login');
  };

  return (
    <div className="flex h-screen overflow-hidden bg-gray-50">
      <aside className="flex h-full w-64 shrink-0 flex-col border-r border-gray-200 bg-white">
        {/* Sticky top — never scrolls */}
        <div className="shrink-0 border-b border-gray-100 p-4">
          <Link href="/dashboard" className="flex items-center gap-2">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary-500 font-display text-sm font-bold text-white">
              A
            </div>
            <span className="truncate font-display text-base font-semibold text-ink-900">
              AI Marketing Team
            </span>
          </Link>
          <WorkspaceSwitcher />
        </div>

        {/* Scrolls independently if the nav list ever outgrows the sidebar */}
        <nav className="flex-1 overflow-y-auto p-3">
          {NAV_GROUPS.map((group, groupIndex) => (
            <div key={group.label || 'top'} className={groupIndex > 0 ? 'mt-4' : ''}>
              {group.label && (
                <p className="mb-1 px-3 text-xs font-semibold uppercase tracking-wide text-gray-400">
                  {group.label}
                </p>
              )}
              <div className="flex flex-col gap-1">
                {group.items.map((item) => {
                  const isActive = router.pathname === item.href;
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      className={`flex items-center justify-between rounded-lg px-3 py-2 text-sm font-medium transition ${
                        isActive
                          ? 'bg-primary-50 text-primary-700'
                          : 'text-gray-600 hover:bg-gray-100 hover:text-ink-900'
                      }`}
                    >
                      <span>{item.label}</span>
                      {item.href === '/inbox' && urgentInboxCount > 0 && (
                        <span className="rounded-full bg-danger-500 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                          {urgentInboxCount}
                        </span>
                      )}
                    </Link>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        {/* Sticky bottom — never scrolls */}
        <div className="shrink-0 border-t border-gray-100 p-3">
          <p className="truncate px-3 text-xs text-gray-400">{user?.email}</p>
          <button
            type="button"
            onClick={handleLogout}
            className="mt-1 w-full rounded-lg px-3 py-2 text-left text-sm font-medium text-gray-600 transition hover:bg-gray-100 hover:text-danger-600"
          >
            Log out
          </button>
        </div>
      </aside>

      {/* Scrolls completely independently of the sidebar */}
      <main className="h-full flex-1 overflow-y-auto">
        <div className="mx-auto max-w-5xl px-6 py-10">{children}</div>
      </main>
    </div>
  );
}
