// Finds the product pages a page links to. Pure functions over HTML (the caller fetches), so each rule is testable with a small fixture.
const cheerio = require('cheerio');
const { isProductUrl, isListingUrl, normalizeUrl, sameSite, NOT_PRODUCT_WORDS } = require('./urlRules');
const { jsonLdListUrls, stateProducts } = require('./structured');

const ASSET = /\.(jpe?g|png|gif|webp|svg|avif|css|js|pdf|zip|mp4|ico|xml|json)(\?|$)/i;

const segs = (u) => { try { return new URL(u).pathname.split('/').filter(Boolean).map((s) => s.toLowerCase()); } catch { return []; } };

// Links that are plainly product pages (by their address), in page order, de-duplicated.
const productLinks = (html, pageUrl) => {
  const $ = cheerio.load(html);
  const strict = [];
  const loose = [];
  const add = (list, href) => {
    const n = normalizeUrl(href, pageUrl);
    if (!n || ASSET.test(n) || !sameSite(n, pageUrl) || n === normalizeUrl(pageUrl)) return;
    if (!list.includes(n)) list.push(n);
  };
  jsonLdListUrls($, pageUrl).forEach((u) => add(strict, u));
  $('a[href]').each((_, el) => {
    const href = $(el).attr('href');
    if (!href || /^(#|mailto:|tel:|javascript:)/i.test(href)) return;
    const n = normalizeUrl(href, pageUrl);
    if (!n) return;
    if (isProductUrl(n)) add(strict, n);
    // a card that wraps a picture and points one level into the site is often a product on shops with plain addresses (/blue-backpack)
    else if ($(el).find('img').length && !isListingUrl(n)) {
      const s = segs(n);
      if (s.length >= 1 && s.length <= 3 && !s.some((x) => NOT_PRODUCT_WORDS.has(x))) add(loose, n);
    }
  });
  return { strict, loose };
};

// The "next page" address of a listing, if it has one.
const nextPageUrl = (html, pageUrl) => {
  const $ = cheerio.load(html);
  const rel = $('link[rel="next"], a[rel="next"]').first().attr('href');
  const n = rel && normalizeUrl(rel, pageUrl);
  return n && sameSite(n, pageUrl) && n !== normalizeUrl(pageUrl) ? n : null;
};

// Product addresses listed in a sitemap (<loc> entries), and sub-sitemaps to look in next.
const sitemapEntries = (xml) => {
  const locs = [...String(xml || '').matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)].map((m) => m[1].replace(/&amp;/g, '&'));
  return { products: locs.filter((u) => isProductUrl(u)), sitemaps: locs.filter((u) => /\.xml(\?|$)/i.test(u) && /product|shop|catalog|store|item/i.test(u)) };
};

// Products a listing page shows in full (name, price, picture) even though their own pages cannot be read, e.g. a script-built shop that ships its data as JSON.
const listedProducts = (html, pageUrl) => stateProducts(cheerio.load(html), pageUrl);

module.exports = { productLinks, nextPageUrl, sitemapEntries, listedProducts };
