import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { useDispatch, useSelector } from 'react-redux';
import { useAdminMeQuery, useAdminSignOutMutation } from '../../store/api/adminApi';
import { clearAdminSession } from '../../store/slices/adminSlice';
import { visibleSections, canSee, sectionByKey, rememberAdminDestination, forgetAdminDestination } from '../../utils/admin';
import BrandMark from '../layout/BrandMark';
import Spinner from '../common/Spinner';
import { ErrorState } from '../common/states';
import { AdminSignIn, AdminMfaSetup } from './AdminSignIn';

const Centered = ({ children }) => <div className="flex min-h-screen flex-col items-center justify-center bg-gray-50 px-4 py-10">{children}</div>;
const Back = () => <Link href="/dashboard" className="mt-4 text-sm font-medium text-primary-600 hover:underline">Back to your workspace</Link>;

// The frame around every Admin panel page. Nothing of a page is rendered until the server has said this person is an administrator whose role may open it
// and they have an admin session. The server checks each request again; this only decides what to show.
export default function AdminShell({ section, children }) {
  const router = useRouter();
  const dispatch = useDispatch();
  const status = useSelector((state) => state.auth.status);
  const signedIn = status === 'authenticated';
  const token = useSelector((state) => state.admin.token);
  const me = useAdminMeQuery(undefined, { skip: !signedIn, refetchOnMountOrArgChange: true });
  const [signOut] = useAdminSignOutMutation();
  const [menu, setMenu] = useState(false);
  const admin = me.data && me.data.admin;
  const current = sectionByKey(section);

  useEffect(() => {
    if (status !== 'unauthenticated' || !router.isReady) return;
    rememberAdminDestination(current ? current.href : '/admin');
    router.replace('/login');
  }, [status, router, current]);
  useEffect(() => { if (me.data) forgetAdminDestination(); }, [me.data]); // arrived: the next sign-in goes to the usual place

  if (!signedIn || me.isLoading) return <Centered><Spinner /></Centered>;
  if (me.isError) return <Centered><ErrorState onRetry={me.refetch} error={me.error} message="The Admin panel could not be loaded." /><Back /></Centered>;
  if (!admin) return <Centered><p id="admin-denied" className="text-sm text-gray-600">This account does not have access to the Admin panel.</p><Back /></Centered>;
  if (admin.mfaRequired && !admin.mfaEnabled) return <Centered><AdminMfaSetup admin={admin} /><Back /></Centered>;
  if (!token) return <Centered><AdminSignIn admin={admin} /><Back /></Centered>;

  const end = async () => { try { await signOut().unwrap(); } catch { /* the local session ends regardless */ } dispatch(clearAdminSession()); };
  const nav = (
    <nav aria-label="Admin" className="flex flex-col gap-1 p-3">
      {visibleSections(admin.permissions).map((s) => (
        <Link key={s.key} href={s.href} onClick={() => setMenu(false)} aria-current={s.key === section ? 'page' : undefined}
          className={`rounded-lg px-3 py-2.5 text-sm font-medium transition ${s.key === section ? 'bg-primary-100 text-primary-700' : 'text-gray-600 hover:bg-primary-50 hover:text-ink-900'}`}>
          {s.label}
        </Link>
      ))}
    </nav>
  );

  return (
    <div id="admin-panel" className="min-h-screen bg-gray-50 lg:flex">
      <aside className="border-b border-primary-100 bg-white lg:sticky lg:top-0 lg:h-screen lg:w-[240px] lg:shrink-0 lg:overflow-y-auto lg:border-b-0 lg:border-r">
        <div className="flex items-center justify-between gap-2 px-4 py-3">
          <span className="flex items-center gap-2.5"><BrandMark size={30} /><span className="font-display text-base font-semibold text-ink-900">Admin</span></span>
          <button type="button" className="rounded-lg border border-gray-200 px-3 py-1.5 text-sm lg:hidden" aria-expanded={menu} onClick={() => setMenu((v) => !v)}>Menu</button>
        </div>
        <div className={menu ? 'block' : 'hidden lg:block'}>
          {nav}
          <div className="border-t border-primary-100 p-4 text-sm">
            <p id="admin-role" className="font-medium text-ink-900">{admin.roleLabel}</p>
            <button id="admin-signout" type="button" onClick={end} className="mt-2 block text-primary-600 hover:underline">Close admin session</button>
            <Link href="/dashboard" className="mt-2 block text-primary-600 hover:underline">Back to your workspace</Link>
          </div>
        </div>
      </aside>
      <main className="min-w-0 flex-1 px-4 py-6 md:px-8 md:py-8">
        <div className="mx-auto max-w-5xl">
          {current && !canSee(current, admin.permissions)
            ? <p id="admin-no-permission" className="text-sm text-gray-600">Your role does not include this section.</p>
            : children(admin)}
        </div>
      </main>
    </div>
  );
}
