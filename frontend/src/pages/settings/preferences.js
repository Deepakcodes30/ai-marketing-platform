import LegacyRedirect from '../../components/common/LegacyRedirect';

// The original address, kept so old links and bookmarks still work: Preferences is gone and Your profile is its own Settings page (see constants/legacyRoutes.js).
export default function PreferencesRedirect() {
  return <LegacyRedirect from="/settings/preferences" />;
}
