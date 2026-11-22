import LegacyRedirect from '../../components/common/LegacyRedirect';

// The original address, kept so old links and bookmarks still work: it opens Brand Profile inside Settings (see constants/legacyRoutes.js).
export default function BrandRedirect() {
  return <LegacyRedirect from="/brand" />;
}
