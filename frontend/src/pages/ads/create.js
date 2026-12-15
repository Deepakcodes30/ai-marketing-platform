import LegacyRedirect from '../../components/common/LegacyRedirect';

// "Create campaign" used to be its own four-step page that did what the Drafts view does. There is one place now: this address only forwards to it
// (with the goal, plan, account and budget the link carried), so older links and bookmarks still work (see constants/legacyRoutes.js).
export default function CreateCampaignPage() {
  return <LegacyRedirect from="/ads/create" />;
}
