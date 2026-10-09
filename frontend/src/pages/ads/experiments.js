import LegacyRedirect from '../../components/common/LegacyRedirect';

// Experiments moved to Analytics → Experiments (Step 27). This address is kept so links and bookmarks still work (see constants/legacyRoutes.js).
export default function AdsExperimentsPage() {
  return <LegacyRedirect from="/ads/experiments" />;
}
