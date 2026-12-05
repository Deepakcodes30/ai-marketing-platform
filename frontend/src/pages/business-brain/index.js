import LegacyRedirect from '../../components/common/LegacyRedirect';

// The original address, kept so old links and bookmarks still work: it opens Brand & Business in Settings, because the Business Brain itself is no longer shown (see constants/legacyRoutes.js).
export default function BusinessBrainRedirect() {
  return <LegacyRedirect from="/business-brain" />;
}
