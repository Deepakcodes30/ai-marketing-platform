import LegacyRedirect from '../../components/common/LegacyRedirect';

// The original address, kept so old links and bookmarks still work: it opens Google Ad Copy Intelligence inside Ads (see constants/legacyRoutes.js).
export default function GoogleCreativeIntelligencePage() {
  return <LegacyRedirect from="/google-creative-intelligence" />;
}
