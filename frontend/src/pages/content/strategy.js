import LegacyRedirect from '../../components/common/LegacyRedirect';

// The original address of "Strategy & voice", kept so old links and bookmarks still work. There is one strategy for the whole business, on Home, and the brand voice
// is in Settings > Brand & Business (see constants/legacyRoutes.js). Content pillars have their own tab in Content.
export default function ContentStrategyHubRedirect() {
  return <LegacyRedirect from="/content/strategy" />;
}
