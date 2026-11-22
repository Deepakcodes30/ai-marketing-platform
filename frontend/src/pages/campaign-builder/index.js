import LegacyRedirect from '../../components/common/LegacyRedirect';

// The original address, kept so old links and bookmarks still work: it opens AI Campaign Builder inside Ads (see constants/legacyRoutes.js).
export default function CampaignBuilderPage() {
  return <LegacyRedirect from="/campaign-builder" />;
}
