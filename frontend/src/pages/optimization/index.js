import LegacyRedirect from '../../components/common/LegacyRedirect';

// The original address, kept so old links and bookmarks still work: it opens Automated Optimization inside Ads (see constants/legacyRoutes.js).
export default function OptimizationPage() {
  return <LegacyRedirect from="/optimization" />;
}
