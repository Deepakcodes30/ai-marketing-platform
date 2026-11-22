import { useRouter } from 'next/router';
import { useSelector } from 'react-redux';
import SettingsPage from '../../components/settings/SettingsPage';
import Section from '../../components/home/Section';
import ViewChips from '../../components/common/ViewChips';
import Spinner from '../../components/common/Spinner';
import ProfilePanel from '../../components/settings/panels/ProfilePanel';
import { PREFERENCE_VIEWS, PREFERENCES_BASE, settingsView, viewHref } from '../../utils/settingsViews';
import { useGetOptimizationSettingsQuery } from '../../store/api/optimizationApi';
import { autonomySummary } from '../../utils/settingsHub';

// How much the AI may do on its own. The levels are the ones Automated Optimization already has, summed up here; changing one happens there, action by action.
function AutonomyPreferences() {
  const organizationId = useSelector((state) => state.workspace.activeOrganizationId);
  const settings = useGetOptimizationSettingsQuery(organizationId, { skip: !organizationId });
  const s = autonomySummary(settings.data ? settings.data.settings || [] : null);
  return (
    <>
      <Section id="autonomy" title="AI autonomy and approvals" link={{ href: '/ads/campaigns?view=optimization', label: 'Change in Automated Optimization' }} state={settings} lines={2} empty={s && s.total === 0 ? s.line : undefined}>
        {s && s.total > 0 && (
          <>
            <p id="autonomy-line" className="text-sm text-ink-900">{s.line}</p>
            <p className="mt-1 text-xs text-gray-500">Across {s.total} kinds of ad optimization. Posts and campaigns always wait for your approval before anything goes live.</p>
          </>
        )}
      </Section>
    </>
  );
}

export default function PreferencesPage() {
  const router = useRouter();
  const view = settingsView(PREFERENCE_VIEWS, router.query.view);
  const body = !router.isReady ? <div className="flex justify-center py-12"><Spinner /></div> : { preferences: <AutonomyPreferences />, profile: <ProfilePanel /> }[view.key];
  return (
    <SettingsPage title="Preferences" intro="How much the AI is allowed to do without asking you, and your own profile.">
      <ViewChips label="Preference views" items={PREFERENCE_VIEWS} current={view.key} hrefFor={(v) => viewHref(PREFERENCES_BASE, v.key)} />
      <div id="preferences-view" data-view={view.key}>{body}</div>
    </SettingsPage>
  );
}
