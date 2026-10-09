import { useSelector } from 'react-redux';
import SettingsPage from '../../components/settings/SettingsPage';
import Section from '../../components/home/Section';
import { useGetOptimizationSettingsQuery } from '../../store/api/optimizationApi';
import { autonomySummary } from '../../utils/settingsHub';

// How much the AI may do on its own. The levels are the ones Automated Optimization already has, summed up here; changing one happens there, action by action.
export default function PreferencesPage() {
  const organizationId = useSelector((state) => state.workspace.activeOrganizationId);
  const settings = useGetOptimizationSettingsQuery(organizationId, { skip: !organizationId });
  const s = autonomySummary(settings.data ? settings.data.settings || [] : null);
  return (
    <SettingsPage title="Preferences" intro="How much the AI is allowed to do without asking you.">
      <Section id="autonomy" title="AI autonomy and approvals" link={{ href: '/optimization', label: 'Change in Automated Optimization' }} state={settings} lines={2} empty={s && s.total === 0 ? s.line : undefined}>
        {s && s.total > 0 && (
          <>
            <p id="autonomy-line" className="text-sm text-ink-900">{s.line}</p>
            <p className="mt-1 text-xs text-gray-500">Across {s.total} kinds of ad optimization. Posts and campaigns always wait for your approval before anything goes live.</p>
          </>
        )}
      </Section>
    </SettingsPage>
  );
}
