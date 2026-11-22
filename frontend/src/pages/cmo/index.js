import LegacyRedirect from '../../components/common/LegacyRedirect';

// The original address, kept so old links and bookmarks still work: it opens the AI CMO plan on Home (see constants/legacyRoutes.js). The briefing, readiness,
// what needs a decision, what is left alone and Refresh plan are all there now.
export default function CmoPage() {
  return <LegacyRedirect from="/cmo" />;
}
