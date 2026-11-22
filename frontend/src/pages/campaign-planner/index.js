import LegacyRedirect from '../../components/common/LegacyRedirect';

// The original address, kept so old links and bookmarks still work: it opens AI Campaign Planner inside Ads (see constants/legacyRoutes.js).
export default function CampaignPlannerPage() {
  return <LegacyRedirect from="/campaign-planner" />;
}
