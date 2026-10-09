import LegacyRedirect from '../../components/common/LegacyRedirect';

// The original address, kept so old links and bookmarks still work: it opens Ads → Experiments (see constants/legacyRoutes.js).
export default function ExperimentsPage() {
  return <LegacyRedirect from="/experiments" />;
}
