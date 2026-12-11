// The product importer's pure parts: what an address says, what a page states, which links a listing holds.
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { isProductUrl, isListingUrl, isRootUrl, normalizeUrl, sameSite } = require('../../src/services/productImport/urlRules');
const { readProduct, shopifyJsonUrl, fromShopifyJson, parsePrice } = require('../../src/services/productImport/structured');
const { productLinks, nextPageUrl, sitemapEntries } = require('../../src/services/productImport/discover');

describe('addresses', () => {
  test('product pages of many shapes', () => {
    for (const u of ['https://crateeasy.com/ProductDetails?id=95', 'https://x.com/products/blue-bag', 'https://x.com/collections/nike/products/air-1', 'https://x.com/p/123', 'https://x.com/product.php?pid=7',
      'https://x.com/?p=123&post_type=product', 'https://x.com/?product=blue', 'https://x.com/dp/B0123', 'https://x.com/shop/blue-bag', 'https://x.com/product/blue-bag/']) assert.equal(isProductUrl(u), true, u);
  });
  test('listings, roots and other pages are not product pages', () => {
    for (const u of ['https://x.com/', 'https://x.com/products', 'https://x.com/collections/nike', 'https://x.com/brand/nike', 'https://x.com/shop', 'https://x.com/cart', 'https://x.com/blog/products-we-love', 'https://x.com/category?id=4']) assert.equal(isProductUrl(u), false, u);
    assert.equal(isListingUrl('https://x.com/brand/nike'), true);
    assert.equal(isListingUrl('https://x.com/collections/nike/products/air-1'), false);
    assert.equal(isRootUrl('https://x.com/'), true);
    assert.equal(isRootUrl('https://x.com/?utm_source=ig'), true);
    assert.equal(isRootUrl('https://x.com/?id=3'), false);
  });
  test('normalising keeps the product id and drops tracking + fragments', () => {
    assert.equal(normalizeUrl('https://X.com/ProductDetails?id=95&utm_source=a#top'), 'https://x.com/ProductDetails?id=95');
    assert.equal(normalizeUrl('/products/a/', 'https://x.com/shop'), 'https://x.com/products/a');
    assert.equal(normalizeUrl('javascript:void(0)'), null);
    assert.equal(sameSite('https://www.x.com/a', 'https://x.com/b'), true);
    assert.equal(sameSite('https://y.com/a', 'https://x.com/b'), false);
  });
});

describe('structured data', () => {
  const ld = (o) => `<html><head><script type="application/ld+json">${JSON.stringify(o)}</script></head><body></body></html>`;
  test('schema.org Product with offers and images', () => {
    const p = readProduct(ld({ '@context': 'https://schema.org', '@type': 'Product', name: 'Trail Backpack', description: '<p>Light &amp; strong</p>', image: ['/a.jpg', 'https://cdn.x.com/b.jpg'], brand: { name: 'Acme' }, offers: { '@type': 'Offer', price: '1,299.50', priceCurrency: 'INR' } }), 'https://x.com/products/bag');
    assert.equal(p.name, 'Trail Backpack'); assert.equal(p.price, 1299.5); assert.equal(p.description, 'Light & strong');
    assert.deepEqual(p.images, ['https://x.com/a.jpg', 'https://cdn.x.com/b.jpg']); assert.equal(p.brand, 'Acme');
  });
  test('ProductGroup in an @graph gives variants with their own price and picture', () => {
    const p = readProduct(ld({ '@graph': [{ '@type': 'WebSite', name: 'Shop' }, { '@type': 'ProductGroup', name: 'Tee', hasVariant: [
      { '@type': 'Product', name: 'Tee Red', image: '/red.jpg', offers: { price: 10 } }, { '@type': 'Product', name: 'Tee Blue', image: '/blue.jpg', offers: [{ price: 12 }] }] }] }), 'https://x.com/products/tee');
    assert.equal(p.name, 'Tee'); assert.equal(p.price, 10);
    assert.deepEqual(p.variants, [{ name: 'Tee Red', price: 10, imageUrl: 'https://x.com/red.jpg' }, { name: 'Tee Blue', price: 12, imageUrl: 'https://x.com/blue.jpg' }]);
  });
  test('Open Graph product tags and microdata work when there is no JSON-LD', () => {
    const og = readProduct('<meta property="og:type" content="product"><meta property="og:title" content="Mug"><meta property="og:image" content="/m.jpg"><meta property="product:price:amount" content="249">', 'https://x.com/p/1');
    assert.equal(og.name, 'Mug'); assert.equal(og.price, 249); assert.deepEqual(og.images, ['https://x.com/m.jpg']);
    const md = readProduct('<div itemscope itemtype="https://schema.org/Product"><span itemprop="name">Lamp</span><img itemprop="image" src="/l.jpg"><meta itemprop="price" content="40"></div>', 'https://x.com/p/2');
    assert.equal(md.name, 'Lamp'); assert.equal(md.price, 40);
  });
  test('a site-wide og:title without product signals is not a product', () => {
    assert.equal(readProduct('<meta property="og:title" content="Crate Easy"><meta property="og:type" content="website">', 'https://crateeasy.com/ProductDetails?id=95'), null);
  });
  test('Shopify feed: prices are in cents, "Default Title" is no variant', () => {
    assert.equal(shopifyJsonUrl('https://s.com/collections/a/products/blue-bag?variant=1'), 'https://s.com/collections/a/products/blue-bag.js');
    assert.equal(shopifyJsonUrl('https://s.com/ProductDetails?id=1'), null);
    const p = fromShopifyJson({ title: 'Bag', description: '<b>Nice</b>', price: 129900, images: ['//cdn.s.com/1.jpg'], type: 'Bags', vendor: 'Acme', variants: [{ title: 'Red', price: 129900, featured_image: { src: 'https://cdn.s.com/red.jpg' } }, { title: 'Blue', price: 139900 }] }, 'https://s.com/products/bag');
    assert.equal(p.price, 1299); assert.deepEqual(p.images, ['https://cdn.s.com/1.jpg']); assert.equal(p.variants[0].imageUrl, 'https://cdn.s.com/red.jpg'); assert.equal(p.variants[1].price, 1399);
    assert.equal(fromShopifyJson({ title: 'X', variants: [{ title: 'Default Title', price: 100 }] }, 'https://s.com/').variants.length, 0);
  });
  test('prices', () => { assert.equal(parsePrice('₹ 1,299'), 1299); assert.equal(parsePrice('Rs. 499/-'), 499); assert.equal(parsePrice('free'), null); assert.equal(parsePrice(-3), null); });
});

describe('finding products on a listing', () => {
  const page = `<a href="/products/a"><img></a><a href="/products/a#reviews">r</a><a href="/ProductDetails?id=2&utm_source=x">b</a><a href="/cart">cart</a><a href="/blue-bag"><img></a>
    <a href="https://other.com/products/z">other</a><a href="/products/p.jpg">pic</a><link rel="next" href="?page=2">`;
  test('strict product links, de-duplicated, same site only', () => {
    const { strict, loose } = productLinks(page, 'https://x.com/collections/nike');
    assert.deepEqual(strict, ['https://x.com/products/a', 'https://x.com/ProductDetails?id=2']);
    assert.deepEqual(loose, ['https://x.com/blue-bag']);
    assert.equal(nextPageUrl(page, 'https://x.com/collections/nike'), 'https://x.com/collections/nike?page=2');
  });
  test('ItemList in JSON-LD', () => {
    const html = `<script type="application/ld+json">${JSON.stringify({ '@type': 'ItemList', itemListElement: [{ '@type': 'ListItem', url: '/items-a' }, { '@type': 'ListItem', item: { '@id': '/items-b' } }] })}</script>`;
    assert.deepEqual(productLinks(html, 'https://x.com/brand/n').strict, ['https://x.com/items-a', 'https://x.com/items-b']);
  });
  test('sitemap', () => {
    const r = sitemapEntries('<urlset><url><loc>https://x.com/products/a</loc></url><url><loc>https://x.com/about</loc></url><loc>https://x.com/sitemap_products_1.xml</loc></urlset>');
    assert.deepEqual(r.products, ['https://x.com/products/a']); assert.deepEqual(r.sitemaps, ['https://x.com/sitemap_products_1.xml']);
  });
});
