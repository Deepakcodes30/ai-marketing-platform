import LegacyRedirect from '../../components/common/LegacyRedirect';

// The original address, kept so old links and bookmarks still work: it opens the past-posts panel of Content > Library (see constants/legacyRoutes.js).
export default function PastPostsPage() {
  return <LegacyRedirect from="/past-posts" />;
}
