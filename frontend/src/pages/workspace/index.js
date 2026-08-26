import Link from "next/link";
import { useRouter } from "next/router";
import { useDispatch, useSelector } from "react-redux";
import { useGetOrganizationsQuery } from "../../store/api/organizationApi";
import { useSetActiveOrganizationMutation } from "../../store/api/userApi";
import { setActiveOrganization } from "../../store/slices/workspaceSlice";
import { useAuthGuard } from "../../hooks/useAuthGuard";
import AppLayout from "../../components/layout/AppLayout";
import Spinner from "../../components/common/Spinner";

export default function WorkspaceSwitcherPage() {
  const router = useRouter();
  const dispatch = useDispatch();
  const { isLoading: authLoading, status } = useAuthGuard();
  const { data, isLoading } = useGetOrganizationsQuery(undefined, {
    skip: status !== "authenticated",
  });
  const [persistActiveOrganization] = useSetActiveOrganizationMutation();
  const activeOrganizationId = useSelector(
    (state) => state.workspace.activeOrganizationId
  );

  if (authLoading || isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50">
        <Spinner />
      </div>
    );
  }

  const organizations = data?.organizations || [];

  const handleSelect = (id) => {
    dispatch(setActiveOrganization(id));
    persistActiveOrganization({ organizationId: id }).catch(() => {});
    router.push("/dashboard");
  };

  return (
    <AppLayout>
      <div className="flex items-center justify-between">
        <h1 className="font-display text-2xl font-bold text-ink-900">
          Your businesses
        </h1>
        <Link
          href="/workspace/new"
          className="rounded-lg bg-primary-500 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-primary-600">
          + Create new business
        </Link>
      </div>

      <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
        {organizations.map((org) => (
          <button
            key={org.id}
            onClick={() => handleSelect(org.id)}
            className={`rounded-2xl border bg-white p-6 text-left shadow-sm transition hover:border-primary-300 ${
              org.id === activeOrganizationId
                ? "border-primary-500 ring-2 ring-primary-100"
                : "border-gray-200"
            }`}>
            <p className="font-display text-lg font-semibold text-ink-900">
              {org.name}
            </p>
            <p className="mt-1 text-sm text-gray-500">
              {org.industry} · {org.country}
            </p>
            {org.id === activeOrganizationId && (
              <p className="mt-3 text-xs font-medium text-primary-600">
                Currently active
              </p>
            )}
          </button>
        ))}
      </div>
    </AppLayout>
  );
}
