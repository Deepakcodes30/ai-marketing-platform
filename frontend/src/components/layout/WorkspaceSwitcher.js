import { useState, useRef, useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { useDispatch, useSelector } from 'react-redux';
import { useGetOrganizationsQuery } from '../../store/api/organizationApi';
import { useSetActiveOrganizationMutation } from '../../store/api/userApi';
import { setActiveOrganization } from '../../store/slices/workspaceSlice';

export default function WorkspaceSwitcher() {
  const [open, setOpen] = useState(false);
  const containerRef = useRef(null);
  const router = useRouter();
  const dispatch = useDispatch();
  const activeOrganizationId = useSelector((state) => state.workspace.activeOrganizationId);

  const { data } = useGetOrganizationsQuery();
  const [persistActiveOrganization] = useSetActiveOrganizationMutation();

  const organizations = data?.organizations || [];
  const activeOrg = organizations.find((org) => org.id === activeOrganizationId);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleSelect = (id) => {
    if (id !== activeOrganizationId) {
      dispatch(setActiveOrganization(id));
      persistActiveOrganization({ organizationId: id }).catch(() => {});
    }
    setOpen(false);
    router.push('/dashboard');
  };

  return (
    <div className="relative mt-3" ref={containerRef}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between rounded-lg border border-gray-200 px-3 py-2 text-left transition hover:border-primary-300"
      >
        <span className="truncate text-sm font-medium text-ink-900">
          {activeOrg?.name || 'Select workspace'}
        </span>
        <span className="ml-2 shrink-0 text-gray-400">{open ? '▴' : '▾'}</span>
      </button>

      {open && (
        <div className="absolute left-0 right-0 z-20 mt-1 max-h-72 overflow-y-auto rounded-lg border border-gray-200 bg-white p-1 shadow-lg">
          {organizations.map((org) => (
            <button
              key={org.id}
              type="button"
              onClick={() => handleSelect(org.id)}
              className={`block w-full truncate rounded-md px-2.5 py-2 text-left text-sm transition ${
                org.id === activeOrganizationId
                  ? 'bg-primary-50 text-primary-700'
                  : 'text-gray-700 hover:bg-gray-50'
              }`}
            >
              {org.name}
            </button>
          ))}
          <div className="my-1 border-t border-gray-100" />
          <Link
            href="/workspace/new"
            onClick={() => setOpen(false)}
            className="block rounded-md px-2.5 py-2 text-sm font-medium text-primary-600 hover:bg-gray-50"
          >
            + Create new business
          </Link>
          <Link
            href="/workspace"
            onClick={() => setOpen(false)}
            className="block rounded-md px-2.5 py-2 text-sm text-gray-500 hover:bg-gray-50"
          >
            Manage workspaces
          </Link>
        </div>
      )}
    </div>
  );
}
