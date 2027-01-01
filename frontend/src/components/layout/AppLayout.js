import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/router';
import Link from 'next/link';
import { useSelector, useDispatch } from 'react-redux';
import { Home, PenSquare, Megaphone, Inbox, BarChart3, Settings, Menu, X } from 'lucide-react';
import { endSession } from '../../store/api/baseApi';
import { useLogoutMutation } from '../../store/api/authApi';
import { useGetHomeSummaryQuery } from '../../store/api/homeDashboardApi';
import { PRIMARY_SECTION_KEYS, FOOTER_SECTION_KEYS, sectionsByKeys, sectionForPath } from '../../constants/navigation';
import WorkspaceSwitcher from './WorkspaceSwitcher';
import SectionNav from './SectionNav';
import CreateMenu from './CreateMenu';
import CreditsMeter from './CreditsMeter';
import CreditsNotice from './CreditsNotice';
import ViewerNotice from './ViewerNotice';
import AttentionBell from './AttentionBell';
import BrandMark from './BrandMark';
import SuspendedBusiness from './SuspendedBusiness';
import { useGetOrganizationsQuery } from '../../store/api/organizationApi';
import { showQuickCreate } from '../../utils/quickCreate';

// One sidebar, seven rows: the five places the person works in, a divider, then Settings. Everything else is a page inside one of them (SectionNav), so no page
// has lost its address or its link. The same list is used in the persistent desktop sidebar and in the slide-over drawer on small screens.
const ICONS = { home: Home, content: PenSquare, ads: Megaphone, inbox: Inbox, analytics: BarChart3, settings: Settings };

function NavRow({ section, active, badge, onNavigate }) {
  const Icon = ICONS[section.key];
  return (
    <Link
      href={section.href}
      onClick={onNavigate}
      aria-current={active ? 'page' : undefined}
      className={`flex items-center justify-between rounded-lg px-3 py-2.5 text-sm font-medium transition ${
        active ? 'bg-primary-100 text-primary-700' : 'text-gray-600 hover:bg-primary-50 hover:text-ink-900'
      }`}
    >
      <span className="flex items-center gap-2.5">
        <Icon size={17} strokeWidth={2} className={active ? 'text-primary-600' : 'text-gray-500'} />
        {section.label}
      </span>
      {badge > 0 && <span className="rounded-full bg-danger-500 px-1.5 py-0.5 text-[10px] font-semibold text-white" aria-label={`${badge} need attention`}>{badge}</span>}
    </Link>
  );
}

function NavList({ pathname, urgentInboxCount, onNavigate }) {
  const current = sectionForPath(pathname);
  const row = (section) => (
    <NavRow key={section.key} section={section} active={!!current && current.key === section.key} badge={section.key === 'inbox' ? urgentInboxCount : 0} onNavigate={onNavigate} />
  );
  return (
    <nav aria-label="Main" className="flex-1 overflow-y-auto p-3">
      <div className="flex flex-col gap-1">{sectionsByKeys(PRIMARY_SECTION_KEYS).map(row)}</div>
      <div className="my-3 border-t border-primary-100" />
      <div className="flex flex-col gap-1">{sectionsByKeys(FOOTER_SECTION_KEYS).map(row)}</div>
    </nav>
  );
}

// markOnly: on a phone's top bar there is no room for the name beside the buttons, so only the mark shows there (the name is in the menu that opens from it).
function Brand({ onNavigate, markOnly = false }) {
  return (
    <Link href="/dashboard" onClick={onNavigate} className="flex min-w-0 items-center gap-2.5">
      <BrandMark size={32} className="shrink-0" />
      <span className={`truncate font-display text-base font-semibold text-ink-900 ${markOnly ? 'hidden sm:inline' : ''}`}>AI Marketing Team</span>
    </Link>
  );
}

export default function AppLayout({ children, user }) {
  const router = useRouter();
  const dispatch = useDispatch();
  const [logoutRequest] = useLogoutMutation();
  const activeOrganizationId = useSelector((state) => state.workspace.activeOrganizationId);
  const { data: organizationData, isFetching: isCheckingBusiness, refetch: checkBusiness } = useGetOrganizationsQuery();
  const activeBusiness = (organizationData?.organizations || []).find((o) => o.id === activeOrganizationId);
  const suspended = activeBusiness?.status === 'suspended' && router.pathname !== '/workspace/new'; // starting another business is still possible
  const { data: summaryData } = useGetHomeSummaryQuery(activeOrganizationId, { skip: !activeOrganizationId || activeBusiness?.status === 'suspended', pollingInterval: 60000 });
  const urgentInboxCount =
    (summaryData?.summary?.needsAttention?.escalatedComplaintCount || 0) + (summaryData?.summary?.needsAttention?.unreadInboxCount || 0);

  const currentSection = sectionForPath(router.pathname);
  const quickCreate = !suspended && showQuickCreate(currentSection && currentSection.key);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const menuButtonRef = useRef(null);
  const closeButtonRef = useRef(null);

  // the drawer closes whenever the person goes somewhere (including back/forward), on Escape, and the page behind it does not scroll while it is open
  useEffect(() => { setDrawerOpen(false); }, [router.asPath]);
  useEffect(() => {
    if (!drawerOpen) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setDrawerOpen(false); };
    document.addEventListener('keydown', onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    if (closeButtonRef.current) closeButtonRef.current.focus();
    const button = menuButtonRef.current;
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = previous;
      if (button) button.focus();
    };
  }, [drawerOpen]);

  const handleLogout = async () => {
    // Tell the server first (it revokes the refresh token and clears the cookie), but a failed request must not leave the browser signed in.
    try { await logoutRequest().unwrap(); } catch { /* the local session is ended regardless */ }
    endSession(dispatch);
    router.push('/login');
  };

  const account = (
    <div className="shrink-0 border-t border-primary-100 p-3">
      <CreditsMeter className="mb-3" />
      <p className="truncate px-3 text-xs text-gray-400">{user?.email}</p>
      <button
        type="button"
        onClick={handleLogout}
        className="mt-1 w-full rounded-lg px-3 py-2 text-left text-sm font-medium text-gray-600 transition hover:bg-primary-50 hover:text-ink-900"
      >
        Log out
      </button>
    </div>
  );

  return (
    <div className="flex h-screen overflow-hidden bg-gray-50">
      {/* desktop: the persistent sidebar */}
      <aside className="hidden h-full w-[240px] shrink-0 flex-col border-r border-primary-100 bg-white md:flex">
        <div className="relative shrink-0 border-b border-primary-100 p-4">
          <div className="flex items-center justify-between gap-2"><Brand /><AttentionBell organizationId={activeOrganizationId} className="shrink-0 md:static" panelClassName="md:left-3 md:right-3 md:w-auto" /></div>
          <WorkspaceSwitcher />
          {quickCreate && <CreateMenu className="mt-3" />}
        </div>
        <NavList pathname={router.pathname} urgentInboxCount={urgentInboxCount} />
        {account}
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {/* small screens: a top bar with a menu button instead of a sidebar that would take 224px of the width */}
        <header className="flex h-14 shrink-0 items-center gap-3 border-b border-primary-100 bg-white px-4 md:hidden">
          <button
            ref={menuButtonRef}
            type="button"
            onClick={() => setDrawerOpen(true)}
            aria-label="Open navigation"
            aria-expanded={drawerOpen}
            aria-controls="mobile-navigation"
            className="relative -ml-1 rounded-lg p-2 text-gray-600 hover:bg-primary-50 hover:text-ink-900"
          >
            <Menu size={20} />
            {urgentInboxCount > 0 && <span className="absolute right-1 top-1 h-2 w-2 rounded-full bg-danger-500" />}
          </button>
          <Brand markOnly />
          <div className="ml-auto flex items-center gap-1">
            <AttentionBell organizationId={activeOrganizationId} />
            {quickCreate && <CreateMenu compact />}
          </div>
        </header>

        <main className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto max-w-6xl px-4 py-6 md:px-6 md:py-10">
            {suspended ? <SuspendedBusiness name={activeBusiness.name} onCheck={checkBusiness} isChecking={isCheckingBusiness} /> : (
              <>
                <ViewerNotice />
                <CreditsNotice />
                <SectionNav />
                {children}
              </>
            )}
          </div>
        </main>
      </div>

      {drawerOpen && (
        <div className="fixed inset-0 z-40 md:hidden">
          <div className="absolute inset-0 bg-ink-900/60" onClick={() => setDrawerOpen(false)} aria-hidden="true" />
          <aside id="mobile-navigation" role="dialog" aria-modal="true" aria-label="Navigation" className="absolute inset-y-0 left-0 flex w-72 max-w-[85vw] flex-col bg-white shadow-xl">
            <div className="flex shrink-0 items-start justify-between border-b border-primary-100 p-4">
              <div className="min-w-0 flex-1">
                <Brand />
                <WorkspaceSwitcher />
              </div>
              <button ref={closeButtonRef} type="button" onClick={() => setDrawerOpen(false)} aria-label="Close navigation" className="-mr-1 ml-2 rounded-lg p-2 text-gray-600 hover:bg-primary-50 hover:text-ink-900">
                <X size={18} />
              </button>
            </div>
            <NavList pathname={router.pathname} urgentInboxCount={urgentInboxCount} onNavigate={() => setDrawerOpen(false)} />
            {account}
          </aside>
        </div>
      )}
    </div>
  );
}
