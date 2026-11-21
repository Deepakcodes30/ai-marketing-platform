import LegacyRedirect from '../../components/common/LegacyRedirect';

// The original address, kept so old links and bookmarks still work: it opens Strategy (see constants/legacyRoutes.js). Marketing strategy and content
// strategy are now two sections of one Strategy, and everything this page did - make one, read it, track a KPI as a goal, see older ones - is there.
export default function MarketingStrategyPage() {
  return <LegacyRedirect from="/marketing-strategy" />;
}
