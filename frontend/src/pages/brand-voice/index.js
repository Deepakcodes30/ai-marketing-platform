import LegacyRedirect from '../../components/common/LegacyRedirect';

// The original address, kept so old links and bookmarks still work: Brand voice is now a view of Settings > Brand & Business (see constants/legacyRoutes.js).
export default function BrandVoiceRedirect() {
  return <LegacyRedirect from="/brand-voice" />;
}
