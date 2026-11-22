import LegacyRedirect from '../../components/common/LegacyRedirect';

// The original address, kept so old links and bookmarks still work: it opens Meta Ads inside Ads (see constants/legacyRoutes.js).
export default function MetaAdsRedirect() {
  return <LegacyRedirect from="/meta-ads" />;
}
