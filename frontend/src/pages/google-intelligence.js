import LegacyRedirect from '../components/common/LegacyRedirect';

// The original address, kept so old links and bookmarks still work: it opens Google Search Intelligence inside Ads (see constants/legacyRoutes.js).
export default function GoogleIntelligencePage() {
  return <LegacyRedirect from="/google-intelligence" />;
}
