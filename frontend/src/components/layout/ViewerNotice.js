import { useSelector } from 'react-redux';
import { useGetOrganizationQuery } from '../../store/api/organizationApi';

// A viewer can look at everything but cannot change, send or spend anything; the server refuses it. Say so once, at the top, rather than letting every button fail.
export default function ViewerNotice() {
  const organizationId = useSelector((state) => state.workspace.activeOrganizationId);
  const { data } = useGetOrganizationQuery(organizationId, { skip: !organizationId });
  const org = data && data.organization;
  if (!org || String(org.role).toLowerCase() !== 'viewer') return null;
  return (
    <div id="viewer-notice" role="note" className="mb-4 rounded-lg border border-gray-200 bg-white px-3.5 py-2.5 text-sm text-gray-600">
      You have view-only access to {org.name}. You can look around, but changes, sending and spending are turned off. Ask an owner or admin if you need more access.
    </div>
  );
}
