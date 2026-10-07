import { useEffect } from 'react';
import { useRouter } from 'next/router';
import { useSelector, useDispatch } from 'react-redux';
import { useGetOrganizationsQuery } from '../store/api/organizationApi';
import { useGetMeQuery, useSetActiveOrganizationMutation } from '../store/api/userApi';
import { setActiveOrganization } from '../store/slices/workspaceSlice';

export function useWorkspaceGuard() {
  const router = useRouter();
  const dispatch = useDispatch();
  const authStatus = useSelector((state) => state.auth.status);
  const activeOrganizationId = useSelector((state) => state.workspace.activeOrganizationId);

  const {
    data: orgsData,
    isLoading: orgsLoading,
    isSuccess: orgsLoaded,
  } = useGetOrganizationsQuery(undefined, { skip: authStatus !== 'authenticated' });

  const {
    data: meData,
    isSuccess: meLoaded,
    isError: meErrored,
  } = useGetMeQuery(undefined, { skip: authStatus !== 'authenticated' });

  const [persistActiveOrganization] = useSetActiveOrganizationMutation();

  useEffect(() => {
    // No session, no workspace. Without this, the guard of a page that is still mounted while the person logs out can run once more with the
    // data it already had and write the old workspace straight back into localStorage after it was cleared.
    if (authStatus !== 'authenticated') return;
    // Wait for both calls to settle (or the user-fetch to fail) before
    // deciding, so we don't briefly pick the wrong workspace on load.
    if (!orgsLoaded || (!meLoaded && !meErrored)) return;

    const organizations = orgsData?.organizations || [];

    if (organizations.length === 0) {
      router.replace('/workspace/new');
      return;
    }

    const stillValid = organizations.some((org) => org.id === activeOrganizationId);
    if (stillValid) return;

    // Prefer the workspace the server remembers (works across devices/browsers);
    // fall back to whichever business comes first if that's no longer valid.
    const serverPreferredId = meData?.user?.lastActiveOrganizationId;
    const serverPreferredValid = organizations.some((org) => org.id === serverPreferredId);
    const nextId = serverPreferredValid ? serverPreferredId : organizations[0].id;

    dispatch(setActiveOrganization(nextId));
    if (!serverPreferredValid) {
      persistActiveOrganization({ organizationId: nextId }).catch(() => {});
    }
  }, [
    authStatus,
    orgsLoaded,
    orgsData,
    meLoaded,
    meErrored,
    meData,
    activeOrganizationId,
    dispatch,
    router,
    persistActiveOrganization,
  ]);

  return {
    isLoading: authStatus !== 'authenticated' || orgsLoading,
    organizations: orgsData?.organizations || [],
  };
}
