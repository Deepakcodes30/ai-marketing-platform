import SettingsPage from '../../components/settings/SettingsPage';
import ProfilePanel from '../../components/settings/panels/ProfilePanel';

// Your own name and password. (It used to be one view of a "Preferences" page; the AI-autonomy summary that sat beside it is gone, because the controls it summed up
// are in Ads > Optimization.)
export default function ProfilePage() {
  return (
    <SettingsPage title="Your profile" intro="Your name and password.">
      <div id="profile-view"><ProfilePanel /></div>
    </SettingsPage>
  );
}
