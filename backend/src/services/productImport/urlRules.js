// What a web address says about the page behind it, without opening it. Pure functions (no network), so every rule is testable with plain strings.
// Used by the product importer to tell a single product page from a collection / brand / category page from a site's front page, and to recognise product links of
// every common shape: /products/blue-bag, /product/blue-bag, /p/123, ProductDetails?id=95, product.php?pid=7, /?product=blue-bag, /?p=123 ...
const { URL } = require('url');

const PRODUCT_WORDS = new Set(['product', 'products', 'item', 'items', 'p', 'pd', 'dp', 'goods', 'sku', 'prod']);
const LISTING_WORDS = new Set(['collections', 'collection', 'category', 'categories', 'catalog', 'catalogue', 'brand', 'brands', 'shop', 'store', 'c', 'cat', 'department', 'departments', 'dept', 'search', 'tag', 'tags', 'series', 'range', 'all', 'new', 'sale', 'offers', 'deals', 'vendors', 'manufacturer', 'manufacturers']);
const NOT_PRODUCT_WORDS = new Set(['cart', 'basket', 'checkout', 'login', 'signin', 'sign-in', 'register', 'signup', 'account', 'my-account', 'wishlist', 'blog', 'blogs', 'news', 'article', 'articles', 'pages', 'page', 'policies', 'policy', 'privacy', 'terms', 'about', 'aboutus', 'about-us', 'contact', 'contact-us', 'faq', 'faqs', 'help', 'support', 'returns', 'shipping', 'track', 'order', 'orders', 'press', 'careers', 'stores', 'store-locator', 'sitemap', 'feed', 'rss', 'cdn', 'assets', 'static', 'wp-content', 'wp-json', 'wp-admin', 'cdn-cgi']);
// "ProductDetails", "product-detail", "product_view", "viewproduct", "product.php", "productpage" ...
const PRODUCT_PAGE_NAME = /(^|[-_/])(view)?product[-_]?(details?|view|page|info|information|show|item)?(\.(php|aspx?|jsp|html?|cfm))?$/i;
const ID_PARAMS = ['id', 'pid', 'productid', 'product_id', 'prodid', 'prod_id', 'itemid', 'item_id', 'item', 'sku', 'p', 'product', 'productcode', 'code', 'sid', 'gid'];
const TRACKING = /^(utm_.*|fbclid|gclid|msclkid|mc_cid|mc_eid|ref|ref_|referrer|source|_ga|_gl|spm|cmpid|campaign|affiliate|aff|igshid)$/i;

const parse = (u, base) => { try { return new URL(u, base); } catch { return null; } };
const segments = (url) => url.pathname.split('/').filter(Boolean).map((s) => decodeURIComponent(s).toLowerCase());
const lowerParams = (url) => { const m = new Map(); url.searchParams.forEach((v, k) => m.set(k.toLowerCase(), v)); return m; };

const isRootUrl = (u) => { const url = parse(u); return !!url && (url.pathname === '/' || url.pathname === '') && ![...url.searchParams.keys()].some((k) => !TRACKING.test(k)); };

// Does this address look like ONE product's page?
const isProductUrl = (u) => {
  const url = parse(u); if (!url) return false;
  const segs = segments(url); const params = lowerParams(url);
  if (segs.some((s) => NOT_PRODUCT_WORDS.has(s))) return false;
  const last = segs[segs.length - 1] || '';
  // /products/<handle>, /product/<handle>, /p/<id>, /collections/x/products/<handle> ...
  const i = segs.findIndex((s) => PRODUCT_WORDS.has(s));
  if (i > -1 && i < segs.length - 1) return true;
  // ProductDetails?id=95, product.php?pid=7, view-product/12
  if (PRODUCT_PAGE_NAME.test(last) && [...params.keys()].some((k) => ID_PARAMS.includes(k))) return true;
  if (/(^|[-_])(view)?product[-_]?(details?|view|page|info)?$/.test(segs[segs.length - 2] || '') && last) return true;
  // any "product" path with an id-looking query value
  if (segs.some((s) => s.includes('product')) && [...params.entries()].some(([k, v]) => ID_PARAMS.includes(k) && v)) return true;
  // WooCommerce / WordPress style addresses
  if (!segs.length && (params.get('product') || (params.get('post_type') === 'product' && params.get('p')))) return true;
  // /shop/<slug> or /store/<slug>: one level below a shop root is, on most small sites, a product
  if (segs.length === 2 && (segs[0] === 'shop' || segs[0] === 'store') && !LISTING_WORDS.has(segs[1])) return true;
  return false;
};

// Does it look like a list of products (a collection, a category, a brand, a search)?
const isListingUrl = (u) => {
  const url = parse(u); if (!url) return false;
  if (isProductUrl(u)) return false;
  const segs = segments(url); const params = lowerParams(url);
  if (segs.some((s) => LISTING_WORDS.has(s) || PRODUCT_WORDS.has(s) && s.endsWith('s'))) return true;
  return ['brand', 'category', 'cat', 'collection', 'q', 'search', 's', 'tag', 'manufacturer'].some((k) => params.has(k));
};

// One address per page: no #fragment, no tracking parameters, parameters in a fixed order, no trailing slash.
const normalizeUrl = (u, base) => {
  const url = parse(u, base); if (!url || !/^https?:$/.test(url.protocol)) return null;
  url.hash = '';
  const keep = [...url.searchParams.entries()].filter(([k]) => !TRACKING.test(k)).sort(([a], [b]) => a.localeCompare(b));
  url.search = '';
  keep.forEach(([k, v]) => url.searchParams.append(k, v));
  url.hostname = url.hostname.toLowerCase();
  let out = url.toString();
  if (url.pathname.length > 1 && url.pathname.endsWith('/') && !url.search) out = out.replace(/\/$/, '');
  return out;
};

const registrable = (host) => String(host).toLowerCase().replace(/^www\./, '');
const sameSite = (a, b) => { const x = parse(a); const y = parse(b); return !!x && !!y && registrable(x.hostname) === registrable(y.hostname); };

module.exports = { isProductUrl, isListingUrl, isRootUrl, normalizeUrl, sameSite, NOT_PRODUCT_WORDS };
