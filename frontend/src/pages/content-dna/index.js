import LegacyRedirect from '../../components/common/LegacyRedirect';

// The original address, kept so old links and bookmarks still work: it opens Content DNA inside Analytics (see constants/legacyRoutes.js).
export default function ContentDnaRedirect() {
  return <LegacyRedirect from="/content-dna" />;
}
