import LegacyRedirect from '../../components/common/LegacyRedirect';

// The original address, kept so old links and bookmarks still work: it opens Marketing Dashboard inside Analytics (see constants/legacyRoutes.js).
export default function MarketingDashboardRedirect() {
  return <LegacyRedirect from="/marketing-dashboard" />;
}
