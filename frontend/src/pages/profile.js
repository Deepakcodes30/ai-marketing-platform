import LegacyRedirect from '../components/common/LegacyRedirect';

// The original address, kept so old links and bookmarks still work: it opens Your Profile inside Settings (see constants/legacyRoutes.js).
export default function ProfileRedirect() {
  return <LegacyRedirect from="/profile" />;
}
