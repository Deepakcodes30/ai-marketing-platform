import { useSelector } from 'react-redux';
import SettingsPage from '../../components/settings/SettingsPage';
import Section from '../../components/home/Section';
import { useGetOrganizationQuery } from '../../store/api/organizationApi';
import { useGetPlanQuery } from '../../store/api/planApi';
import { workspaceOverview } from '../../utils/settingsHub';

// The business you are working in, your role in it, and the plan it is on. Switching or creating a business is on its own page, linked from here.
export default function WorkspaceSettingsPage() {
  const organizationId = useSelector((state) => state.workspace.activeOrganizationId);
  const org = useGetOrganizationQuery(organizationId, { skip: !organizationId });
  const organization = org.data && org.data.organization;
  const planId = organization && organization.planId;
  const plan = useGetPlanQuery(planId, { skip: !planId });
  const planKnown = !organization ? undefined : !planId ? null : plan.data ? plan.data.plan || plan.data : undefined;
  const w = workspaceOverview(organization, planKnown);
  return (
    <SettingsPage title="Workspace" intro="Your business, your role in it, and its plan." secondary={[{ label: 'Your businesses', href: '/workspace' }]}>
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
        <Section id="plan" title="Plan" state={planId ? plan : org} lines={2}>
          {w && w.plan === undefined ? null : w && (
            <div id="plan-detail">
              <p className="text-sm font-medium text-ink-900">{w.plan.name || 'No plan'}</p>
              {w.plan.detail && <p className="mt-0.5 text-sm text-gray-500">{w.plan.detail}</p>}
              {w.plan.features && w.plan.features.length > 0 && <p className="mt-2 text-xs text-gray-500">Includes: {w.plan.features.join(', ')}</p>}
            </div>
          )}
        </Section>
      </div>
    </SettingsPage>
  );
}
