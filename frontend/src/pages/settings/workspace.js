import { useSelector } from 'react-redux';
import SettingsPage from '../../components/settings/SettingsPage';
import Section from '../../components/home/Section';
import { useGetOrganizationQuery } from '../../store/api/organizationApi';
import { workspaceOverview } from '../../utils/settingsHub';

// The business you are working in, your role in it, and the plan it is on. Switching or creating a business is on its own page, linked from here.
export default function WorkspaceSettingsPage() {
  const organizationId = useSelector((state) => state.workspace.activeOrganizationId);
  const org = useGetOrganizationQuery(organizationId, { skip: !organizationId });
  const organization = org.data && org.data.organization;
  const w = workspaceOverview(organization, undefined);
  return (
    <SettingsPage title="Workspace" intro="Your business and your role in it." secondary={[{ label: 'Your businesses', href: '/workspace' }]}>
      <div className="flex flex-col gap-8">
        <Section id="business" title="Business" link={{ href: '/workspace', label: 'Switch or create a business' }} state={org} lines={2} empty={!w && !org.isLoading ? 'No business is selected.' : undefined}>
          {w && (
            <dl className="grid gap-x-8 gap-y-3 sm:grid-cols-3">
              <div><dt className="text-xs text-gray-400">Name</dt><dd id="org-name" className="text-sm font-medium text-ink-900">{w.name}</dd></div>
              <div><dt className="text-xs text-gray-400">Industry and country</dt><dd className="text-sm text-ink-900">{[w.industry, w.country].filter(Boolean).join(' · ') || 'Not set'}</dd></div>
              <div><dt className="text-xs text-gray-400">Your role</dt><dd id="org-role" className="text-sm text-ink-900">{w.role || 'Not available'}</dd></div>
            </dl>
          )}
          <p className="mt-3 text-xs text-gray-400">Inviting teammates and setting permissions is not available yet.</p>
        </Section>
      </div>
    </SettingsPage>
  );
}
