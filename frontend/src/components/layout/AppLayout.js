import { useState } from 'react';
import { useRouter } from 'next/router';
import Link from 'next/link';
import { useSelector, useDispatch } from 'react-redux';
import {
  LayoutDashboard,
  Share2,
  Megaphone,
  BarChart3,
  Sparkles,
  Compass,
  ClipboardCheck,
  User,
  ChevronDown,
} from 'lucide-react';
import { endSession } from '../../store/api/baseApi';
import { useLogoutMutation } from '../../store/api/authApi';
import { useGetHomeSummaryQuery } from '../../store/api/homeDashboardApi';
import WorkspaceSwitcher from './WorkspaceSwitcher';

// Organized around what the person actually came here to do, not the
// order any of this was built in. Social Media and Meta Ads are the
// product's two main features, so they sit right after Dashboard, always
// expanded. Everything that supports those two (brand/strategy research,
// content and creative generation) is real, still one click away, but
// collapsed by default so it doesn't read as one long undifferentiated
// list of features.
const PRIMARY_GROUPS = [
  {
    key: 'dashboard',
    label: null,
    icon: LayoutDashboard,
    items: [{ href: '/dashboard', label: 'Dashboard' }, { href: '/cmo', label: 'AI CMO' }],
  },
  {
    key: 'brand-setup',
    label: null,
    icon: ClipboardCheck,
    items: [{ href: '/brand-setup', label: 'Brand Setup' }],
  },
  {
    key: 'social',
    label: 'Social Media',
    icon: Share2,
    items: [
      { href: '/content-calendar', label: 'AI Content Generator' },
      { href: '/social-accounts', label: 'Connected Accounts' },
      { href: '/past-posts', label: 'Past posts' },
      { href: '/content-dna', label: 'Content DNA' },
      { href: '/scheduler', label: 'Scheduler' },
      { href: '/inbox', label: 'Inbox' },
    ],
  },
  {
    key: 'ads',
    label: 'Ads Manager',
    icon: Megaphone,
    items: [
      { href: '/meta-ads', label: 'Meta Campaigns' },
      { href: '/google-ads', label: 'Google Campaigns' },
      { href: '/google-creative-intelligence', label: 'Google Ad Copy Intelligence' },
      { href: '/google-intelligence', label: 'Google Search Intelligence' },
      { href: '/learning', label: 'Learning Loop' },
      { href: '/campaign-planner', label: 'AI Campaign Planner' },
      { href: '/campaign-builder', label: 'AI Campaign Builder' },
      { href: '/creative-intelligence', label: 'Creative Intelligence' },
      { href: '/creative-dna', label: 'Creative DNA' },
      { href: '/experiments', label: 'Experiments' },
      { href: '/optimization', label: 'Automated Optimization' },
    ],
  },
  {
    key: 'analytics',
    label: 'Analytics',
    icon: BarChart3,
    items: [
      { href: '/marketing-dashboard', label: 'Marketing Dashboard' },
      { href: '/weekly-reports', label: 'AI Weekly Report' },
      { href: '/health-score', label: 'Marketing Health Score' },
    ],
  },
];

// Collapsed by default - real, complete tools, not hidden or removed,
// just not competing for attention with the two main features above.
const COLLAPSIBLE_GROUPS = [
  {
    key: 'content',
    label: 'Creative Tools',
    icon: Sparkles,
    items: [
      { type: 'divider', label: 'Manual, one-at-a-time tools' },
      { href: '/hooks', label: 'Hooks' },
      { href: '/captions', label: 'Captions' },
      { href: '/scripts', label: 'Scripts' },
      { href: '/ad-copy', label: 'Ad Copy' },
      { href: '/creatives', label: 'Creatives' },
      { href: '/carousels', label: 'Carousels' },
      { href: '/videos', label: 'Videos' },
    ],
  },
  {
    key: 'strategy',
    label: 'Strategy & Brand',
    icon: Compass,
    items: [
      { href: '/products', label: 'Products' },
      { href: '/business-brain', label: 'Business Brain' },
      { href: '/marketing-audit', label: 'Marketing Audit' },
    ],
  },
];

function NavLink({ item, isActive, urgentInboxCount }) {
  return (
    <Link
      href={item.href}
      className={`flex items-center justify-between rounded-lg px-3 py-1.5 text-sm transition ${
        isActive ? 'bg-primary-50 font-medium text-primary-700' : 'text-gray-600 hover:bg-gray-100 hover:text-ink-900'
      }`}
    >
      <span>{item.label}</span>
      {item.href === '/inbox' && urgentInboxCount > 0 && (
        <span className="rounded-full bg-danger-500 px-1.5 py-0.5 text-[10px] font-semibold text-white">{urgentInboxCount}</span>
      )}
    </Link>
  );
}

function PrimaryGroup({ group, pathname, urgentInboxCount }) {
  const Icon = group.icon;
  const hasActiveChild = group.items.some((item) => item.href === pathname);

  if (!group.label) {
    // Dashboard - a single, bare link, no group chrome.
    return (
      <Link
        href={group.items[0].href}
        className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition ${
          hasActiveChild ? 'bg-primary-50 text-primary-700' : 'text-gray-600 hover:bg-gray-100 hover:text-ink-900'
        }`}
      >
        <Icon size={17} strokeWidth={2} />
        {group.items[0].label}
      </Link>
    );
  }

  return (
    <div>
      <div
        className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-semibold ${
          hasActiveChild ? 'text-primary-700' : 'text-ink-900'
        }`}
      >
        <Icon size={17} strokeWidth={2} className={hasActiveChild ? 'text-primary-600' : 'text-gray-400'} />
        {group.label}
      </div>
      <div className="ml-[1.85rem] flex flex-col gap-0.5 border-l border-gray-100 pl-3">
        {group.items.map((item) => (
          <NavLink key={item.href} item={item} isActive={pathname === item.href} urgentInboxCount={urgentInboxCount} />
        ))}
      </div>
    </div>
  );
}

function CollapsibleGroup({ group, pathname, expanded, onToggle }) {
  const Icon = group.icon;
  const hasActiveChild = group.items.some((item) => item.href === pathname);

  return (
    <div>
      <button
        type="button"
        onClick={onToggle}
        className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-sm font-medium text-gray-500 transition hover:bg-gray-100 hover:text-ink-900"
      >
        <span className="flex items-center gap-2.5">
          <Icon size={16} strokeWidth={2} className={hasActiveChild ? 'text-primary-600' : 'text-gray-400'} />
          {group.label}
        </span>
        <ChevronDown size={15} className={`text-gray-400 transition-transform ${expanded ? 'rotate-180' : ''}`} />
      </button>
      {expanded && (
        <div className="ml-[1.85rem] mt-0.5 flex flex-col gap-0.5 border-l border-gray-100 pl-3">
          {group.items.map((item) =>
            item.type === 'divider' ? (
              <p key={item.label} className="mt-2 px-3 pb-1 text-[10px] font-semibold uppercase tracking-wide text-gray-400">
                {item.label}
              </p>
            ) : (
              <NavLink key={item.href} item={item} isActive={pathname === item.href} />
            )
          )}
        </div>
      )}
    </div>
  );
}

export default function AppLayout({ children, user }) {
  const router = useRouter();
  const dispatch = useDispatch();
  const [logoutRequest] = useLogoutMutation();
  const activeOrganizationId = useSelector((state) => state.workspace.activeOrganizationId);
  const { data: summaryData } = useGetHomeSummaryQuery(activeOrganizationId, { skip: !activeOrganizationId, pollingInterval: 60000 });
  const urgentInboxCount =
    (summaryData?.summary?.needsAttention?.escalatedComplaintCount || 0) + (summaryData?.summary?.needsAttention?.unreadInboxCount || 0);

  // Auto-expand a collapsible group if the person is currently on one of
  // its pages, so navigating there directly (e.g. a bookmark) doesn't
  // hide where they are.
  const [expandedGroups, setExpandedGroups] = useState(() =>
    Object.fromEntries(COLLAPSIBLE_GROUPS.map((g) => [g.key, g.items.some((item) => item.href === router.pathname)]))
  );
  const toggleGroup = (key) => setExpandedGroups((prev) => ({ ...prev, [key]: !prev[key] }));

  const handleLogout = async () => {
    // Tell the server first (it revokes the refresh token and clears the cookie), but a failed request must not leave the browser signed in.
    try { await logoutRequest().unwrap(); } catch { /* the local session is ended regardless */ }
    endSession(dispatch);
    router.push('/login');
  };

  return (
    <div className="flex h-screen overflow-hidden bg-gray-50">
      <aside className="flex h-full w-64 shrink-0 flex-col border-r border-gray-200 bg-white">
        <div className="shrink-0 border-b border-gray-100 p-4">
          <Link href="/dashboard" className="flex items-center gap-2">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary-500 font-display text-sm font-bold text-white">
              A
            </div>
            <span className="truncate font-display text-base font-semibold text-ink-900">AI Marketing Team</span>
          </Link>
          <WorkspaceSwitcher />
        </div>

        <nav className="flex-1 overflow-y-auto p-3">
          <div className="flex flex-col gap-1">
            {PRIMARY_GROUPS.map((group) => (
              <PrimaryGroup key={group.key} group={group} pathname={router.pathname} urgentInboxCount={urgentInboxCount} />
            ))}
          </div>

          <div className="my-3 border-t border-gray-100" />

          <div className="flex flex-col gap-1">
            {COLLAPSIBLE_GROUPS.map((group) => (
              <CollapsibleGroup
                key={group.key}
                group={group}
                pathname={router.pathname}
                expanded={!!expandedGroups[group.key]}
                onToggle={() => toggleGroup(group.key)}
              />
            ))}
          </div>

          <div className="my-3 border-t border-gray-100" />

          <Link
            href="/profile"
            className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition ${
              router.pathname === '/profile' ? 'bg-primary-50 text-primary-700' : 'text-gray-600 hover:bg-gray-100 hover:text-ink-900'
            }`}
          >
            <User size={17} strokeWidth={2} />
            Profile
          </Link>
        </nav>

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

      <main className="h-full flex-1 overflow-y-auto">
        <div className="mx-auto max-w-5xl px-6 py-10">{children}</div>
      </main>
    </div>
  );
}
