import LegacyRedirect from '../../components/common/LegacyRedirect';

// The original address, kept so old links and bookmarks still work: it opens the full setup list on Home (see constants/legacyRoutes.js). Every step, its count,
// its description and the progress bar are there now.
export default function BrandSetupPage() {
  return <LegacyRedirect from="/brand-setup" />;
}
