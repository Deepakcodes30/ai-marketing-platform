import { useRouter } from 'next/router';
import Link from 'next/link';
import { useDispatch } from 'react-redux';
import { logout as logoutAction } from '../../store/slices/authSlice';
import { clearActiveOrganization } from '../../store/slices/workspaceSlice';
import { useLogoutMutation } from '../../store/api/authApi';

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
      <header className="border-b border-gray-200 bg-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary-500 font-display text-sm font-bold text-white">
              A
            </div>
            <span className="font-display text-lg font-semibold text-ink-900">AI Marketing Team</span>
          </div>
          <nav className="flex items-center gap-6 text-sm">
            <Link href="/dashboard" className="text-gray-600 hover:text-ink-900">
              Dashboard
            </Link>
            <Link href="/brand" className="text-gray-600 hover:text-ink-900">
              Brand
            </Link>
            {workspaceName && (
              <Link href="/workspace" className="text-gray-600 hover:text-ink-900">
                {workspaceName}
              </Link>
            )}
            <Link href="/profile" className="text-gray-600 hover:text-ink-900">
              Profile
            </Link>
            <span className="hidden text-gray-400 sm:inline">{user?.email}</span>
            <button onClick={handleLogout} className="font-medium text-primary-600 hover:text-primary-700">
              Log out
            </button>
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-6 py-10">{children}</main>
    </div>
  );
}
