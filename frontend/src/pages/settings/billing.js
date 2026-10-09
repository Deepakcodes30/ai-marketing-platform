import { useSelector } from 'react-redux';
import SettingsPage from '../../components/settings/SettingsPage';
import Section from '../../components/home/Section';
import { useGetOrganizationQuery } from '../../store/api/organizationApi';
import { useGetPlanQuery } from '../../store/api/planApi';
import { workspaceOverview } from '../../utils/settingsHub';

// The plan this business is on, from the plan the account already has. Usage, credits and invoices are not recorded anywhere yet, so they are not shown.
export default function BillingSettingsPage() {
  const organizationId = useSelector((state) => state.workspace.activeOrganizationId);
  const org = useGetOrganizationQuery(organizationId, { skip: !organizationId });
  const organization = org.data && org.data.organization;
  const planId = organization && organization.planId;
  const plan = useGetPlanQuery(planId, { skip: !planId });
  const planKnown = !organization ? undefined : !planId ? null : plan.data ? plan.data.plan || plan.data : undefined;
  const w = workspaceOverview(organization, planKnown);
  return (
    <SettingsPage title="Billing" intro="The plan your business is on.">
      <div className="flex flex-col gap-8">
        <Section id="plan" title="Plan" state={planId ? plan : org} lines={2}>
          {w && w.plan === undefined ? null : w && (
            <div id="plan-detail">
              <p className="text-sm font-medium text-ink-900">{w.plan.name || 'No plan'}</p>
              {w.plan.detail && <p className="mt-0.5 text-sm text-gray-500">{w.plan.detail}</p>}
              {w.plan.features && w.plan.features.length > 0 && <p className="mt-2 text-xs text-gray-500">Includes: {w.plan.features.join(', ')}</p>}
            </div>
          )}
        </Section>
        <p id="billing-note" className="text-xs text-gray-400">Usage, credits and invoices are not available yet.</p>
      </div>
    </SettingsPage>
  );
}
