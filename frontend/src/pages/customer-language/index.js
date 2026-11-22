import LegacyRedirect from '../../components/common/LegacyRedirect';

// The original address, kept so old links and bookmarks still work: it opens Customer Language inside Settings (see constants/legacyRoutes.js).
export default function CustomerLanguageRedirect() {
  return <LegacyRedirect from="/customer-language" />;
}
