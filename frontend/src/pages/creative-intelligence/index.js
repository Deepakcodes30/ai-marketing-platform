import LegacyRedirect from '../../components/common/LegacyRedirect';

// The original address, kept so old links and bookmarks still work: it opens Creative Intelligence inside Ads (see constants/legacyRoutes.js).
export default function CreativeIntelligencePage() {
  return <LegacyRedirect from="/creative-intelligence" />;
}
