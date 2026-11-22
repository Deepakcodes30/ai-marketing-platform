import LegacyRedirect from '../../components/common/LegacyRedirect';

// The original address, kept so old links and bookmarks still work: it opens Business Brain inside Settings (see constants/legacyRoutes.js).
export default function BusinessBrainRedirect() {
  return <LegacyRedirect from="/business-brain" />;
}
