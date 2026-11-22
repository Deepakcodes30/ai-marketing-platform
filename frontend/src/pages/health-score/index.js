import LegacyRedirect from '../../components/common/LegacyRedirect';

// The original address, kept so old links and bookmarks still work: it opens Marketing Health Score inside Analytics (see constants/legacyRoutes.js).
export default function HealthScoreRedirect() {
  return <LegacyRedirect from="/health-score" />;
}
