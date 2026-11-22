import LegacyRedirect from '../components/common/LegacyRedirect';

// The original address, kept so old links and bookmarks still work: it opens Learning Loop inside Analytics (see constants/legacyRoutes.js).
export default function LearningRedirect() {
  return <LegacyRedirect from="/learning" />;
}
