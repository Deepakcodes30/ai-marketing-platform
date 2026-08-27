import { useRouter } from 'next/router';
import Link from 'next/link';
import { useDispatch } from 'react-redux';
import { logout as logoutAction } from '../../store/slices/authSlice';
import { clearActiveOrganization } from '../../store/slices/workspaceSlice';
import { useLogoutMutation } from '../../store/api/authApi';

// Fixed nav — always the same four links, never swapped out for page titles.
// The active business name (workspaceName) is shown separately, as a badge
// next to the logo, not mixed into this list.
const NAV_ITEMS = [
  { href: '/dashboard', label: 'Dashboard' },
  { href: '/brand', label: 'Brand' },
  { href: '/products', label: 'Products' },
  { href: '/competitors', label: 'Competitors' },
  { href: '/business-brain', label: 'Business Brain' },
  { href: '/workspace', label: 'Workspace' },
  { href: '/profile', label: 'Profile' },
];

export default function AppLayout({ children, user, workspaceName }) {
  const router = useRouter();
  const dispatch = useDispatch();
  const [logoutRequest] = useLogoutMutation();

  const handleLogout = async () => {
    await logoutRequest();
    dispatch(logoutAction());
    dispatch(clearActiveOrganization());
    router.push('/login');
  };

  return (
    <div className="min-h-screen bg-gray-50">
      <header className="sticky top-0 z-10 border-b border-gray-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary-500 font-display text-sm font-bold text-white">
              A
            </div>
            <span className="font-display text-lg font-semibold text-ink-900">AI Marketing Team</span>
            {workspaceName && (
              <Link
                href="/workspace"
                className="hidden rounded-full bg-gray-100 px-3 py-1 text-xs font-medium text-gray-600 transition hover:bg-gray-200 sm:inline-block"
              >
                {workspaceName}
              </Link>
            )}
          </div>

          <nav className="flex items-center gap-1 text-sm">
            {NAV_ITEMS.map((item) => {
              const isActive = router.pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`rounded-full px-3.5 py-1.5 font-medium transition ${
                    isActive
                      ? 'bg-primary-50 text-primary-700'
                      : 'text-gray-600 hover:bg-gray-100 hover:text-ink-900'
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
            <span className="mx-2 hidden text-gray-300 sm:inline">|</span>
            <span className="hidden text-gray-400 sm:inline">{user?.email}</span>
            <button
              onClick={handleLogout}
              className="ml-1 rounded-full px-3.5 py-1.5 font-medium text-gray-600 transition hover:bg-gray-100 hover:text-danger-600"
            >
              Log out
            </button>
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-6 py-10">{children}</main>
    </div>
  );
}
