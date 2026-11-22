import LegacyRedirect from '../../components/common/LegacyRedirect';

// The original address, kept so old links and bookmarks still work: it opens Google Ads inside Ads (see constants/legacyRoutes.js).
export default function GoogleAdsRedirect() {
  return <LegacyRedirect from="/google-ads" />;
}
