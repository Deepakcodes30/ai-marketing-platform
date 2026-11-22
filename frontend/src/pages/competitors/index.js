import LegacyRedirect from '../../components/common/LegacyRedirect';

// The original address, kept so old links and bookmarks still work: it opens Competitors inside Settings (see constants/legacyRoutes.js).
export default function CompetitorsRedirect() {
  return <LegacyRedirect from="/competitors" />;
}
