import LegacyRedirect from '../../components/common/LegacyRedirect';

// The original address, kept so old links and bookmarks still work: it opens the captions panel of Content > Library (see constants/legacyRoutes.js).
export default function CaptionsPage() {
  return <LegacyRedirect from="/captions" />;
}
