// "Is this link on the same website as that one?" Used to tell whether an ad sends people to a site where conversion tracking is known to run.
//
// Two web addresses are the same SITE when they share the registrable part of the host: www.shop.com, checkout.shop.com and shop.com are one site; shop.co.uk and shop.com
// are not. Without a full public-suffix list this uses a short list of the multi-part endings that matter in practice, plus the hosting platforms where every customer
// gets a name under the platform's own domain (mystore.myshopify.com and other.myshopify.com are different shops).
const MULTI_PART_ENDINGS = new Set([
  'co.uk', 'org.uk', 'me.uk', 'ltd.uk', 'plc.uk', 'ac.uk', 'gov.uk',
  'com.au', 'net.au', 'org.au', 'co.nz', 'org.nz', 'net.nz',
  'co.in', 'net.in', 'org.in', 'firm.in', 'gen.in', 'ind.in', 'ac.in', 'edu.in', 'gov.in',
  'co.za', 'org.za', 'com.ng', 'co.ke', 'com.gh', 'com.eg',
  'com.br', 'com.ar', 'com.mx', 'com.co', 'com.pe', 'com.cl', 'com.ve',
  'com.sg', 'com.hk', 'com.my', 'com.ph', 'com.vn', 'com.pk', 'com.bd', 'com.lk', 'com.np',
  'co.jp', 'or.jp', 'ne.jp', 'com.cn', 'net.cn', 'org.cn', 'co.kr', 'co.id', 'co.th', 'co.il',
  'com.tr', 'com.sa', 'com.ae', 'com.ua', 'com.pl', 'com.es', 'com.pt', 'com.gr', 'com.ru',
]);
const PLATFORM_ENDINGS = new Set([
  'myshopify.com', 'shopify.com', 'vercel.app', 'netlify.app', 'github.io', 'pages.dev', 'workers.dev', 'herokuapp.com', 'onrender.com', 'web.app', 'firebaseapp.com',
  'wixsite.com', 'wixstudio.io', 'square.site', 'webflow.io', 'blogspot.com', 'wordpress.com', 'mystrikingly.com', 'bigcartel.com', 'myshopline.com', 'mybigcommerce.com',
  'ecwid.com', 'weebly.com', 'carrd.co', 'framer.app', 'framer.website', 'godaddysites.com', 'my.canva.site', 'notion.site', 'substack.com',
]);

// "https://www.Shop.com:8443/p?x=1", "shop.com/p" or a bare host -> "shop.com". Returns '' when there is no usable host (an address, localhost, nothing).
const hostOf = (input) => {
  const raw = String(input == null ? '' : input).trim();
  if (!raw) return '';
  try {
    return new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`).hostname.toLowerCase().replace(/\.$/, '');
  } catch { return ''; }
};

const registrableDomain = (input) => {
  const host = hostOf(input);
  if (!host || !host.includes('.')) return '';
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(':')) return '';
  if (host.endsWith('.local') || host.endsWith('.localhost') || host.endsWith('.internal')) return '';
  const labels = host.split('.');
  const lastTwo = labels.slice(-2).join('.');
  if ((MULTI_PART_ENDINGS.has(lastTwo) || PLATFORM_ENDINGS.has(lastTwo)) && labels.length >= 3) return labels.slice(-3).join('.');
  return lastTwo;
};

const sameSite = (a, b) => {
  const x = registrableDomain(a);
  return !!x && x === registrableDomain(b);
};

// Is `url` on any of the known sites? `known` is a list of hosts or domains.
const isOnKnownSite = (url, known) => {
  const d = registrableDomain(url);
  return !!d && (known || []).some((k) => registrableDomain(k) === d);
};

module.exports = { hostOf, registrableDomain, sameSite, isOnKnownSite };
