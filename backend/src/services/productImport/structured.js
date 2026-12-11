// Reads the product facts a page already states in a machine-readable way: schema.org JSON-LD, Open Graph product tags, microdata, and the page-state JSON that
// frameworks embed (Next.js, Nuxt, ...). Far more reliable than asking an AI to guess from page text, and it carries what text hides: every image, and each variant's
// own price and picture. Pure functions over HTML (no network).
const cheerio = require('cheerio');
const { URL } = require('url');

const MAX_IMAGES = 8;
const MAX_VARIANTS = 30;

const asArray = (v) => (v === undefined || v === null ? [] : Array.isArray(v) ? v : [v]);
const str = (v) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : typeof v === 'number' ? String(v) : '');
const typesOf = (node) => asArray(node && node['@type']).map((t) => String(t).toLowerCase());
const abs = (u, base) => { try { const x = new URL(String(u), base); return /^https?:$/.test(x.protocol) ? x.toString() : null; } catch { return null; } };

// "1,299.00", "₹ 1,299", "Rs. 499/-", 12.5 -> number, or null
const parsePrice = (v) => {
  if (typeof v === 'number') return Number.isFinite(v) && v >= 0 ? v : null;
  const text = String(v === undefined || v === null ? '' : v).replace(/\s/g, '').replace(/^[^\d.]*(rs|inr|usd|eur|gbp)\.?/i, '');
  const m = text.match(/^[^\d]{0,3}(\.\d+)$/) || text.match(/\d[\d,]*(\.\d+)?/);
  if (!m) return null;
  const n = Number(m[0].replace(/,/g, ''));
  return Number.isFinite(n) && n >= 0 ? n : null;
};

const imageList = (v, base) => {
  const out = [];
  for (const item of asArray(v)) {
    const u = typeof item === 'string' ? item : item && (item.url || item.contentUrl || item['@id'] || item.src);
    const a = u && abs(u, base);
    if (a && !out.includes(a)) out.push(a);
  }
  return out;
};

const html = (s) => cheerio.load(`<div>${String(s || '')}</div>`)('div').text().replace(/\s+/g, ' ').trim();

// ---------------------------------------------------------------- JSON-LD
const jsonLdNodes = ($) => {
  const nodes = [];
  const visit = (n, depth = 0) => {
    if (!n || typeof n !== 'object' || depth > 6) return;
    if (Array.isArray(n)) { n.forEach((x) => visit(x, depth + 1)); return; }
    nodes.push(n);
    if (n['@graph']) visit(n['@graph'], depth + 1);
  };
  $('script[type="application/ld+json"]').each((_, el) => {
    const raw = $(el).contents().text();
    try { visit(JSON.parse(raw)); } catch { try { visit(JSON.parse(raw.replace(/[\u0000-\u001f]+/g, ' '))); } catch { /* not valid JSON: ignore this block */ } }
  });
  return nodes;
};

const offerPrice = (offers) => {
  const list = asArray(offers).flatMap((o) => (o && o.offers ? asArray(o.offers) : [o]));
  const prices = list.map((o) => parsePrice(o && (o.price ?? o.lowPrice ?? (o.priceSpecification && o.priceSpecification.price)))).filter((p) => p !== null);
  return prices.length ? Math.min(...prices) : null;
};

const variantName = (v) => {
  const parts = [str(v.name)];
  const extra = ['color', 'colour', 'size', 'material', 'pattern'].map((k) => str(v[k])).filter(Boolean);
  if (!parts[0] && extra.length) return extra.join(' / ');
  return parts[0];
};

// A schema.org Product or ProductGroup -> our shape.
const fromProductNode = (n, base) => {
  const variants = [];
  const group = asArray(n.hasVariant);
  for (const v of group) {
    const name = variantName(v); if (!name) continue;
    variants.push({ name, price: offerPrice(v.offers), imageUrl: imageList(v.image, base)[0] || null });
  }
  // one product with several named offers (each size or colour is an Offer) reads as variants too
  if (!variants.length) {
    const offers = asArray(n.offers).flatMap((o) => (o && o.offers ? asArray(o.offers) : [o])).filter(Boolean);
    const named = offers.filter((o) => str(o.name) && str(o.name) !== str(n.name));
    if (named.length > 1) named.forEach((o) => variants.push({ name: str(o.name), price: parsePrice(o.price ?? o.lowPrice), imageUrl: imageList(o.image, base)[0] || null }));
  }
  const brand = n.brand && (typeof n.brand === 'string' ? n.brand : n.brand.name);
  const category = Array.isArray(n.category) ? n.category.map(str).filter(Boolean).pop() : str(n.category);
  return {
    name: str(n.name), description: html(n.description), price: offerPrice(n.offers) ?? (variants.map((v) => v.price).filter((p) => p !== null).sort((a, b) => a - b)[0] ?? null),
    images: imageList(n.image, base), category: category ? category.split(/[>/]/).pop().trim() : '', brand: str(brand), url: abs(n.url || n['@id'], base),
    variants: variants.slice(0, MAX_VARIANTS),
  };
};

const jsonLdProducts = ($, base) => jsonLdNodes($).filter((n) => typesOf(n).some((t) => t === 'product' || t === 'productgroup')).map((n) => fromProductNode(n, base)).filter((p) => p.name);

// Addresses listed in a schema.org ItemList (many shops put every product of a collection page there).
const jsonLdListUrls = ($, base) => {
  const urls = [];
  for (const n of jsonLdNodes($).filter((x) => typesOf(x).includes('itemlist'))) {
    for (const el of asArray(n.itemListElement)) {
      const u = abs((el && (el.url || (el.item && (el.item.url || el.item['@id'])) || (typeof el.item === 'string' && el.item))) || '', base);
      if (u && !urls.includes(u)) urls.push(u);
    }
  }
  return urls;
};

// ---------------------------------------------------------------- Open Graph / product meta tags
const metaProduct = ($, base) => {
  const meta = (p) => str($(`meta[property="${p}"], meta[name="${p}"]`).first().attr('content'));
  const type = meta('og:type').toLowerCase();
  const price = parsePrice(meta('product:price:amount') || meta('og:price:amount'));
  if (!(type === 'product' || type === 'og:product' || price !== null || meta('product:retailer_item_id'))) return null;
  const images = []; $('meta[property="og:image"], meta[property="og:image:url"]').each((_, el) => { const u = abs($(el).attr('content'), base); if (u && !images.includes(u)) images.push(u); });
  return { name: meta('og:title'), description: meta('og:description') || meta('description'), price, images, category: meta('product:category'), brand: meta('product:brand'), url: abs(meta('og:url'), base), variants: [] };
};

// ---------------------------------------------------------------- microdata
const microdataProduct = ($, base) => {
  const root = $('[itemtype*="schema.org/Product"]').first();
  if (!root.length) return null;
  const prop = (name) => root.find(`[itemprop="${name}"]`).first();
  const val = (el) => str(el.attr('content') || el.attr('href') || el.attr('src') || el.text());
  const name = val(prop('name')); if (!name) return null;
  const images = []; root.find('[itemprop="image"]').each((_, el) => { const u = abs($(el).attr('content') || $(el).attr('src') || $(el).attr('href'), base); if (u && !images.includes(u)) images.push(u); });
  return { name, description: val(prop('description')), price: parsePrice(val(prop('price'))), images, category: '', brand: '', url: null, variants: [] };
};

// ---------------------------------------------------------------- page state embedded by frameworks
const STATE_SELECTORS = ['script#__NEXT_DATA__', 'script#__NUXT_DATA__', 'script[type="application/json"]'];
const NAME_KEYS = ['name', 'title', 'productName', 'product_name'];
const PRICE_KEYS = ['price', 'salePrice', 'sellingPrice', 'sale_price', 'selling_price', 'finalPrice', 'final_price', 'mrp', 'offerPrice', 'unitPrice'];
const IMAGE_KEYS = ['image', 'images', 'imageUrl', 'image_url', 'img', 'photo', 'photos', 'thumbnail', 'featuredImage', 'featured_image', 'gallery'];

const stateProducts = ($, base) => {
  const found = [];
  let budget = 30000;
  const walk = (n, depth) => {
    if (!n || typeof n !== 'object' || depth > 9 || budget-- < 0) return;
    if (Array.isArray(n)) { n.forEach((x) => walk(x, depth + 1)); return; }
    const name = NAME_KEYS.map((k) => str(n[k])).find(Boolean);
    const priceKey = PRICE_KEYS.find((k) => parsePrice(n[k]) !== null && typeof n[k] !== 'boolean');
    const imgs = IMAGE_KEYS.flatMap((k) => (n[k] ? imageList(typeof n[k] === 'object' && !Array.isArray(n[k]) ? n[k] : n[k], base) : []));
    if (name && name.length >= 2 && name.length <= 200 && priceKey && imgs.length) {
      found.push({ name, description: html(n.description || n.shortDescription || ''), price: parsePrice(n[priceKey]), images: imgs.slice(0, MAX_IMAGES), category: '', brand: '', url: abs(n.url || n.link || n.slug && `/${n.slug}`, base), variants: [] });
    }
    Object.values(n).forEach((x) => walk(x, depth + 1));
  };
  for (const sel of STATE_SELECTORS) {
    $(sel).each((_, el) => { try { walk(JSON.parse($(el).contents().text()), 0); } catch { /* not JSON */ } });
    if (found.length) break;
  }
  return found;
};

// ---------------------------------------------------------------- Shopify's own product feed
// /products/<handle>.js is a public, stable feed on every Shopify store: title, description, every variant (with its own price and picture) and every image.
const SHOPIFY_PATH = /^(.*\/products\/[^/]+?)(?:\.js|\.json)?$/i;
const shopifyJsonUrl = (pageUrl) => { try { const u = new URL(pageUrl); const m = u.pathname.match(SHOPIFY_PATH); return m ? `${u.origin}${m[1]}.js` : null; } catch { return null; } };
const fromShopifyJson = (data, base) => {
  if (!data || typeof data !== 'object' || !data.title) return null;
  const cents = (v) => { const n = Number(v); return Number.isFinite(n) ? n / 100 : null; }; // the .js feed gives prices in the smallest currency unit
  const variants = asArray(data.variants).filter((v) => v && str(v.title) && str(v.title).toLowerCase() !== 'default title').map((v) => ({ name: str(v.title), price: cents(v.price), imageUrl: abs(v.featured_image && v.featured_image.src, base) || null }));
  const prices = asArray(data.variants).map((v) => cents(v && v.price)).filter((p) => p !== null);
  return {
    name: str(data.title), description: html(data.description), price: prices.length ? Math.min(...prices) : cents(data.price), images: imageList(asArray(data.images).map((i) => (typeof i === 'string' ? i.replace(/^\/\//, 'https://') : i)), base).slice(0, MAX_IMAGES),
    category: str(data.type), brand: str(data.vendor), url: null, variants: variants.slice(0, MAX_VARIANTS),
  };
};

// ---------------------------------------------------------------- putting them together
const merge = (a, b) => {
  if (!a) return b; if (!b) return a;
  const images = []; [...a.images, ...b.images].forEach((u) => { if (!images.includes(u)) images.push(u); });
  return { name: a.name || b.name, description: a.description || b.description, price: a.price ?? b.price, images: images.slice(0, MAX_IMAGES), category: a.category || b.category, brand: a.brand || b.brand, url: a.url || b.url, variants: a.variants.length ? a.variants : b.variants };
};

// Everything the page states about the ONE product it is about (null when it states none).
const readProduct = (htmlText, pageUrl) => {
  const $ = cheerio.load(htmlText);
  const ld = jsonLdProducts($, pageUrl);
  const main = ld[0] || null; // the page's own product comes first in practice; a list's products are read from the list
  let out = merge(main, merge(metaProduct($, pageUrl), microdataProduct($, pageUrl)));
  if (!out || !out.name) { const st = stateProducts($, pageUrl); if (st.length === 1) out = merge(out, st[0]); }
  return out && out.name ? out : null;
};

module.exports = { readProduct, jsonLdProducts, jsonLdListUrls, stateProducts, shopifyJsonUrl, fromShopifyJson, parsePrice, merge, MAX_IMAGES };
