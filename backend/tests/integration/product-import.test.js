// The product importer honours the address it is given, reads what pages state, copies pictures, and variants carry their own pictures.
const h = require('../helpers/db');
const { start } = require('../helpers/http');
const { test, describe, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const sharp = require('sharp');
const http = require('../../src/utils/httpFetch.util');
const ssrf = require('../../src/utils/ssrfGuard.util');
const ai = require('../../src/services/ai');
const importer = require('../../src/services/productWebsiteImport.service');

let srv; let png; let ws;
const realFetchHtml = http.fetchHtml; const realFetchGuarded = http.fetchGuarded; const realImage = http.fetchPublicImage; const realAssert = ssrf.assertPublicHttpUrl; const realAi = ai.generateText;
let pages = {}; let fetched = []; let aiPrompts = [];
before(async () => {
  srv = await start();
  png = await sharp({ create: { width: 32, height: 32, channels: 3, background: '#CC3366' } }).png().toBuffer();
  ws = await h.makeWorkspace();
  ssrf.assertPublicHttpUrl = async (u) => new URL(u);
});
after(async () => {
  Object.assign(http, { fetchHtml: realFetchHtml, fetchGuarded: realFetchGuarded, fetchPublicImage: realImage }); ssrf.assertPublicHttpUrl = realAssert; ai.generateText = realAi;
  await srv.close(); await h.sequelize.close();
});
beforeEach(() => {
  pages = {}; fetched = []; aiPrompts = [];
  const get = async (u) => { fetched.push(u); return pages[u] ?? null; };
  http.fetchHtml = get; http.fetchGuarded = get;
  ai.generateText = async ({ prompt }) => { aiPrompts.push(prompt); return JSON.stringify({ name: 'AI name', description: 'ai desc', price: 1, category: 'Bags', features: ['Strong'], benefits: ['Carries more'], usp: 'Lasts', targetAudience: 'Hikers', variants: [{ name: 'AI variant', price: 2 }] }); };
});

const ld = (o, extra = '') => `<html><head><title>x</title><script type="application/ld+json">${JSON.stringify(o)}</script></head><body><h1>${o.name}</h1><p>${'Some words about this item. '.repeat(10)}</p>${extra}</body></html>`;
const product = (name, price, img) => ({ '@context': 'https://schema.org', '@type': 'Product', name, image: img, description: `${name} description`, offers: { '@type': 'Offer', price } });
const org = () => ws.org;

describe('the address decides what is imported', () => {
  test('a product link imports that one product, and only that page is opened', async () => {
    pages['https://shop.test/product/trail-bag'] = ld(product('Trail Bag', 999, ['/img/1.jpg', '/img/2.jpg']));
    pages['https://shop.test/'] = ld(product('Wrong One', 1, []));
    const out = await importer.previewProductsFromWebsite(org(), 'https://shop.test/product/trail-bag');
    assert.equal(out.length, 1); assert.equal(out[0].name, 'Trail Bag'); assert.equal(out[0].price, 999);
    assert.deepEqual(out[0].images, ['https://shop.test/img/1.jpg', 'https://shop.test/img/2.jpg']);
    assert.deepEqual(out[0].features, ['Strong']); // the AI still fills the marketing fields
    assert.equal(out[0].sourceUrl, 'https://shop.test/product/trail-bag');
    assert.ok(fetched.every((u) => u.startsWith('https://shop.test/product/trail-bag')), fetched.join(','));
  });

  test('an address with ?id= (ProductDetails?id=95) is a product page and its id is kept', async () => {
    pages['https://crateeasy.test/ProductDetails?id=95'] = ld(product('Cola Crate', 480, '/c.png'));
    const out = await importer.previewProductsFromWebsite(org(), 'https://crateeasy.test/ProductDetails?id=95&utm_source=ig#top');
    assert.equal(out.length, 1); assert.equal(out[0].name, 'Cola Crate');
    assert.equal(fetched[0], 'https://crateeasy.test/ProductDetails?id=95');
  });

  test('a Shopify product link uses the store feed: variants with their own price and picture', async () => {
    pages['https://s.test/products/tee'] = '<html><body>' + 'tee '.repeat(30) + '</body></html>';
    pages['https://s.test/products/tee.js'] = JSON.stringify({ title: 'Tee', description: '<p>Soft</p>', price: 49900, images: ['//cdn.s.test/t.jpg'], type: 'Shirts', variants: [
      { title: 'Red', price: 49900, featured_image: { src: 'https://cdn.s.test/red.jpg' } }, { title: 'Blue', price: 54900, featured_image: { src: 'https://cdn.s.test/blue.jpg' } }] });
    const [p] = await importer.previewProductsFromWebsite(org(), 'https://s.test/products/tee');
    assert.equal(p.name, 'Tee'); assert.equal(p.price, 499); assert.equal(p.category, 'Shirts');
    assert.deepEqual(p.variants, [{ name: 'Red', price: 499, imageUrl: 'https://cdn.s.test/red.jpg' }, { name: 'Blue', price: 549, imageUrl: 'https://cdn.s.test/blue.jpg' }]);
  });

  test('a brand / collection link imports the products listed on THAT page (and follows "next")', async () => {
    const card = (n) => `<a href="/products/item-${n}"><img src="/t${n}.jpg"></a>`;
    pages['https://shop.test/brand/acme'] = `<html><head><link rel="next" href="/brand/acme?page=2"></head><body>${card(1)}${card(2)}</body></html>`;
    pages['https://shop.test/brand/acme?page=2'] = `<html><body>${card(3)}</body></html>`;
    for (const n of [1, 2, 3]) pages[`https://shop.test/products/item-${n}`] = ld(product(`Item ${n}`, n * 10, '/i.jpg'));
    pages['https://shop.test/'] = `<a href="/products/other"><img></a>`;
    const out = await importer.previewProductsFromWebsite(org(), 'https://shop.test/brand/acme');
    assert.deepEqual(out.map((p) => p.name).sort(), ['Item 1', 'Item 2', 'Item 3']);
    assert.ok(!fetched.includes('https://shop.test/'), 'the front page must not be crawled for a brand link');
  });

  test('a collection page that lists at most the plan limit of products stops there', async () => {
    const cards = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => `<a href="/products/p${n}"><img></a>`).join('');
    pages['https://shop.test/collections/all'] = `<html><body>${cards}</body></html>`;
    for (let n = 1; n <= 8; n += 1) pages[`https://shop.test/products/p${n}`] = ld(product(`P${n}`, 5, '/i.jpg'));
    const out = await importer.previewProductsFromWebsite(org(), 'https://shop.test/collections/all');
    assert.equal(out.length, 5);
  });

  test('a site address looks through the usual shop pages and finds ProductDetails?id= links', async () => {
    pages['https://crateeasy.test/'] = `<a href="/ProductDetails?id=1"><img></a><a href="/ProductDetails?id=2"><img></a>`;
    pages['https://crateeasy.test/ProductDetails?id=1'] = ld(product('Crate One', 10, '/1.jpg'));
    pages['https://crateeasy.test/ProductDetails?id=2'] = ld(product('Crate Two', 20, '/2.jpg'));
    const out = await importer.previewProductsFromWebsite(org(), 'https://crateeasy.test');
    assert.deepEqual(out.map((p) => p.name).sort(), ['Crate One', 'Crate Two']);
  });

  test('/shop/<name> that is really a category page (no product data, many product links) imports its products', async () => {
    const cards = [1, 2, 3, 4].map((n) => `<a href="/products/m${n}"><img></a>`).join('');
    pages['https://shop.test/shop/mens'] = `<html><body>${cards}${'filler text '.repeat(20)}</body></html>`;
    for (let n = 1; n <= 4; n += 1) pages[`https://shop.test/products/m${n}`] = ld(product(`Mens ${n}`, 5, '/i.jpg'));
    const out = await importer.previewProductsFromWebsite(org(), 'https://shop.test/shop/mens');
    assert.deepEqual(out.map((p) => p.name).sort(), ['Mens 1', 'Mens 2', 'Mens 3', 'Mens 4']);
  });

  test('an address that says nothing about itself is read and the page decides', async () => {
    pages['https://shop.test/blue-backpack'] = ld(product('Blue Backpack', 1200, '/b.jpg'));
    const out = await importer.previewProductsFromWebsite(org(), 'https://shop.test/blue-backpack');
    assert.equal(out.length, 1); assert.equal(out[0].name, 'Blue Backpack');
  });
});

describe('what goes wrong is said plainly', () => {
  test('a page that is only a script shell says it loads with JavaScript', async () => {
    pages['https://spa.test/ProductDetails?id=95'] = '<html><head><meta property="og:title" content="Crate Easy"><meta property="og:type" content="website"></head><body><div id="root"></div><script src="/app.js"></script></body></html>';
    await assert.rejects(importer.previewProductsFromWebsite(org(), 'https://spa.test/ProductDetails?id=95'), /JavaScript/);
  });
  test('an address that cannot be opened', async () => {
    await assert.rejects(importer.previewProductsFromWebsite(org(), 'https://down.test/products/a'), /Could not open/);
  });
  test('a collection page with no products', async () => {
    pages['https://shop.test/collections/empty'] = `<html><body>${'nothing here '.repeat(30)}</body></html>`;
    await assert.rejects(importer.previewProductsFromWebsite(org(), 'https://shop.test/collections/empty'), /Could not find any products on that page/);
  });
  test('a product page that cannot be read by the AI still imports what the page states', async () => {
    pages['https://shop.test/products/x'] = ld(product('Plain X', 15, '/x.jpg'));
    ai.generateText = async () => { throw new Error('model down'); };
    const [p] = await importer.previewProductsFromWebsite(org(), 'https://shop.test/products/x');
    assert.equal(p.name, 'Plain X'); assert.equal(p.price, 15); assert.deepEqual(p.features, []);
  });
});

describe('paste product details instead', () => {
  test('text becomes a product to review', async () => {
    const [p] = await importer.previewProductFromText('Hand-poured soy candle, 200g, lavender scent, burns 40 hours. Rs 450.');
    assert.equal(p.name, 'AI name'); assert.ok(aiPrompts[0].includes('soy candle'));
    await assert.rejects(importer.previewProductFromText('hi'), /more of the product details/);
  });
  test('route requires a long enough text and a signed-in member', async () => {
    const res = await srv.call('POST', `/organizations/${ws.org}/products/import-from-text`, { token: ws.owner.token, body: { text: 'short' } });
    assert.equal(res.status, 422);
    const anon = await srv.call('POST', `/organizations/${ws.org}/products/import-from-text`, { body: { text: 'x'.repeat(40) } });
    assert.equal(anon.status, 401);
  });
});

describe('saving an import copies its pictures', () => {
  const bulk = (products) => srv.call('POST', `/organizations/${ws.org}/products/bulk-create`, { token: ws.owner.token, body: { products } });
  test('product and variant pictures are stored on our side; failures are skipped', async () => {
    http.fetchPublicImage = async (u) => (u.includes('missing') ? null : u.includes('notimage') ? Buffer.from('<html>nope</html>') : png);
    const res = await bulk([{ name: 'Imported Tee', price: 10, images: ['https://cdn.test/a.png', 'https://cdn.test/missing.png', 'https://cdn.test/notimage.png'], variants: [
      { name: 'Red', price: 10, imageUrl: 'https://cdn.test/red.png' }, { name: 'Blue', imageUrl: 'https://cdn.test/missing.png' }] }]);
    assert.equal(res.status, 201, res.text);
    const p = res.json.data.products[0];
    assert.equal(p.images.length, 1); assert.ok(!p.images[0].includes('cdn.test'));
    assert.equal(p.source, 'website_import');
    assert.ok(p.variants[0].imageUrl && !p.variants[0].imageUrl.includes('cdn.test')); assert.equal(p.variants[1].imageUrl, null);
  });
  test('the same picture used twice is copied once', async () => {
    let n = 0; http.fetchPublicImage = async () => { n += 1; return png; };
    await bulk([{ name: 'Twice', images: ['https://cdn.test/same.png'], variants: [{ name: 'A', imageUrl: 'https://cdn.test/same.png' }] }]);
    assert.equal(n, 1);
  });
  test('only http(s) picture addresses are accepted', async () => {
    const res = await bulk([{ name: 'Bad', images: ['file:///etc/passwd'] }]);
    assert.equal(res.status, 422);
  });
});

describe('a picture for each variant', () => {
  const upload = (productId, variantId, token = ws.owner.token) => {
    const form = new FormData(); form.append('image', new Blob([png], { type: 'image/png' }), 'v.png');
    return srv.call('POST', `/organizations/${ws.org}/products/${productId}/variants/${variantId}/image`, { token, raw: form });
  };
  const make = async () => (await srv.call('POST', `/organizations/${ws.org}/products`, { token: ws.owner.token, body: { name: `Tee ${h.unique()}`, variants: [{ name: 'Red', price: 5 }, { name: 'Blue', price: 6 }] } })).json.data.product;

  test('each variant keeps its own picture, in a stable order', async () => {
    const p = await make();
    assert.deepEqual(p.variants.map((v) => v.name), ['Red', 'Blue']);
    const r = await upload(p.id, p.variants[1].id);
    assert.equal(r.status, 200, r.text);
    const after = r.json.data.product.variants;
    assert.equal(after[0].imageUrl, null); assert.ok(after[1].imageUrl);
    const cleared = await srv.call('DELETE', `/organizations/${ws.org}/products/${p.id}/variants/${p.variants[1].id}/image`, { token: ws.owner.token });
    assert.equal(cleared.json.data.product.variants[1].imageUrl, null);
  });
  test('saving the product keeps a variant picture; an empty imageUrl clears it', async () => {
    const p = await make();
    await upload(p.id, p.variants[0].id);
    const got = (await srv.call('GET', `/organizations/${ws.org}/products/${p.id}`, { token: ws.owner.token })).json.data.product;
    const keep = got.variants.map((v) => ({ id: v.id, name: v.name, price: v.price, imageUrl: v.imageUrl }));
    const saved = await srv.call('PATCH', `/organizations/${ws.org}/products/${p.id}`, { token: ws.owner.token, body: { variants: keep } });
    assert.ok(saved.json.data.product.variants[0].imageUrl);
    keep[0].imageUrl = '';
    const cleared = await srv.call('PATCH', `/organizations/${ws.org}/products/${p.id}`, { token: ws.owner.token, body: { variants: keep } });
    assert.equal(cleared.json.data.product.variants[0].imageUrl, null);
  });
  test('only the product\'s own variants, and only its own business', async () => {
    const p = await make(); const other = await make();
    assert.equal((await upload(p.id, other.variants[0].id)).status, 404);
    const stranger = await h.makeWorkspace();
    assert.ok([403, 404].includes((await upload(p.id, p.variants[0].id, stranger.owner.token)).status));
    const noFile = await srv.call('POST', `/organizations/${ws.org}/products/${p.id}/variants/${p.variants[0].id}/image`, { token: ws.owner.token });
    assert.equal(noFile.status, 400);
  });
});
