import LegacyRedirect from '../../components/common/LegacyRedirect';

// The original address, kept so old links and bookmarks still work: it opens Social Accounts inside Settings (see constants/legacyRoutes.js).
export default function SocialAccountsRedirect() {
  return <LegacyRedirect from="/social-accounts" />;
}
