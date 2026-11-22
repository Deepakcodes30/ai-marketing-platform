import LegacyRedirect from '../../components/common/LegacyRedirect';

// The original address, kept so old links and bookmarks still work: it opens Products inside Settings (see constants/legacyRoutes.js).
export default function ProductsRedirect() {
  return <LegacyRedirect from="/products" />;
}
