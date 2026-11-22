import LegacyRedirect from '../../components/common/LegacyRedirect';

// The original address, kept so old links and bookmarks still work: it opens Creative DNA inside Ads (see constants/legacyRoutes.js).
export default function CreativeDnaPage() {
  return <LegacyRedirect from="/creative-dna" />;
}
