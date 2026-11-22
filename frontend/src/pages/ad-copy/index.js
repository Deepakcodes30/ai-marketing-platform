import LegacyRedirect from '../../components/common/LegacyRedirect';

// The original address, kept so old links and bookmarks still work: it opens Ad Copy inside Ads (see constants/legacyRoutes.js).
export default function AdCopyPage() {
  return <LegacyRedirect from="/ad-copy" />;
}
