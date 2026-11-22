import LegacyRedirect from '../../components/common/LegacyRedirect';

// The original address, kept so old links and bookmarks still work: it opens Personas inside Settings (see constants/legacyRoutes.js).
export default function PersonasRedirect() {
  return <LegacyRedirect from="/personas" />;
}
