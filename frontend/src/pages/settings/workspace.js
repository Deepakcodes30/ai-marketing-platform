import { useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import BusinessDetailsForm from '../../components/settings/BusinessDetailsForm';
import Notice from '../../components/common/Notice';
import TeamSection from '../../components/settings/TeamSection';
import { canEditDetails } from '../../utils/businessDetails';
import SettingsPage from '../../components/settings/SettingsPage';
import Section from '../../components/home/Section';
import { useGetOrganizationQuery, useGetOrganizationsQuery } from '../../store/api/organizationApi';
import { switchOrganization } from '../../store/switchWorkspace';
import { workspaceOverview } from '../../utils/settingsHub';

const where = (o) => [o.industry, o.country].filter(Boolean).join(' · ') || 'No industry or country set';
const roleName = (r) => (r ? String(r).charAt(0).toUpperCase() + String(r).slice(1) : null);

// The one place to see and manage your businesses: the one you are working in now, every business you belong to (switch to any of them right here), and a way to add another.
// (The left menu can still switch quickly; this page is where they are listed and managed.)
export default function WorkspaceSettingsPage() {
  const dispatch = useDispatch();
  const organizationId = useSelector((state) => state.workspace.activeOrganizationId);
  const org = useGetOrganizationQuery(organizationId, { skip: !organizationId });
  const all = useGetOrganizationsQuery();
  const organization = org.data && org.data.organization;
  const w = workspaceOverview(organization, undefined);
  const list = all.data ? all.data.organizations || [] : null;
  const [editing, setEditing] = useState(false);
  const [saved, setSaved] = useState(false);
  const mayEdit = !!organization && canEditDetails(organization.role);

  return (
    <SettingsPage title="Workspace" intro="The business you are working in, and all the businesses you belong to." primary={{ label: '+ Create new business', href: '/workspace/new' }}>
      <div className="flex flex-col gap-8">
        <Section id="business" title="Current business" state={org} lines={2} empty={!w && !org.isLoading ? 'No business is selected.' : undefined}>
          {w && (
            <dl className="grid gap-x-8 gap-y-3 sm:grid-cols-3">
              <div><dt className="text-xs text-gray-400">Name</dt><dd id="org-name" className="text-sm font-medium text-ink-900">{w.name}</dd></div>
              <div><dt className="text-xs text-gray-400">Industry and country</dt><dd className="text-sm text-ink-900">{[w.industry, w.country].filter(Boolean).join(' · ') || 'Not set'}</dd></div>
              {organization.website && <div><dt className="text-xs text-gray-400">Website</dt><dd id="org-website" className="truncate text-sm text-ink-900">{organization.website}</dd></div>}
              {organization.currency && <div><dt className="text-xs text-gray-400">Currency</dt><dd id="org-currency" className="text-sm text-ink-900">{organization.currency}</dd></div>}
              <div><dt className="text-xs text-gray-400">Your role</dt><dd id="org-role" className="text-sm text-ink-900">{w.role || 'Not available'}</dd></div>
            </dl>
          )}
          {saved && <div id="details-saved" className="mt-3"><Notice message="Business details saved." /></div>}
          {mayEdit && !editing && <button type="button" id="edit-details" onClick={() => { setSaved(false); setEditing(true); }} className="mt-3 text-sm font-medium text-primary-600 hover:underline">Edit details</button>}
          {mayEdit && editing && <BusinessDetailsForm key={organization.id} organization={organization} onDone={(didSave) => { setEditing(false); setSaved(!!didSave); }} />}
          {!mayEdit && organization && <p id="edit-note" className="mt-3 text-xs text-gray-400">Only an owner or admin can change these details.</p>}
        </Section>

        {organization && <TeamSection organizationId={organizationId} myRole={organization.role} />}

        <Section id="businesses" title={list && list.length > 1 ? `Your businesses (${list.length})` : 'Your businesses'} state={all} lines={3}
          empty={list && list.length === 0 ? 'You have no businesses yet. Create one to get started.' : undefined}>
          {list && list.length > 0 && (
            <>
              <ul className="divide-y divide-gray-100 rounded-2xl border border-gray-200 bg-white">
                {list.map((o) => {
                  const current = o.id === organizationId;
                  return (
                    <li key={o.id} data-business={o.id} data-current={current ? 'true' : 'false'} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-ink-900">{o.name}</p>
                        <p className="truncate text-xs text-gray-500">{where(o)}{o.role ? ` · ${roleName(o.role)}` : ''}</p>
                      </div>
                      {current
                        ? <span className="shrink-0 rounded-full bg-primary-50 px-2.5 py-1 text-xs font-medium text-primary-700">Current</span>
                        : <button type="button" onClick={() => dispatch(switchOrganization(o.id))} aria-label={`Switch to ${o.name}`} className="shrink-0 rounded-lg border border-gray-200 px-3 py-1.5 text-sm font-medium text-ink-900 transition hover:border-primary-300 hover:text-primary-700">Switch to this business</button>}
                    </li>
                  );
                })}
              </ul>
              <p className="mt-3 text-xs text-gray-400">Each business keeps its own brand, content, ads and data. Switching changes what every page shows.</p>
            </>
          )}
        </Section>
      </div>
    </SettingsPage>
  );
}
