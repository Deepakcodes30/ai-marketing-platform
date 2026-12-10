import LegacyRedirect from '../../components/common/LegacyRedirect';

// The original address, kept so old links and bookmarks still work: the Advanced tools directory is gone (every page it listed is reachable from its own section), see constants/legacyRoutes.js.
export default function AdvancedToolsRedirect() {
  return <LegacyRedirect from="/settings/advanced" />;
}
