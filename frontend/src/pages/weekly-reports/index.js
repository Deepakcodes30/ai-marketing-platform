import LegacyRedirect from '../../components/common/LegacyRedirect';

// The original address, kept so old links and bookmarks still work: it opens Analytics → Reports (see constants/legacyRoutes.js).
export default function WeeklyReportsPage() {
  return <LegacyRedirect from="/weekly-reports" />;
}
