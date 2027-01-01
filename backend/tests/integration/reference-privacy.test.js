// Uploaded reference photos are private: no public file, no public address anywhere in the database, a link only for their own business, and old ones are moved.
const h = require('../helpers/db');
const { test, describe, before, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const axios = require('axios');
const env = require('../../src/config/env');
const { start } = require('../helpers/http');
const storage = require('../../src/services/storage');
const cloud = require('../../src/services/storage/cloudinary.storage');
const cloudinary = require('cloudinary').v2;
const references = require('../../src/services/referencePhotos.service');
const creatives = require('../../src/services/creativeGeneration.service');
const readiness = require('../../src/services/billingReadiness.service');
const { signAssetAccess } = require('../../src/utils/assetSigning.util');
const { asksForReferences } = require('../../src/utils/referenceKey.util');
const imageProvider = require('../../src/services/image');
const ai = require('../../src/services/ai');
const { Creative, Carousel } = h.models;

const ROOT = path.join(__dirname, '..', '..');
const OPEN = path.join(ROOT, 'uploads', 'creative-references');
const KEPT = path.join(ROOT, 'private-uploads', 'creative-references');
let api; let ws; let other; let png; const undo = []; const made = new Set();
const stub = (o, k, v) => { undo.push([o, k, o[k]]); o[k] = v; };
const file = (url) => fetch(url.startsWith('http') ? url.replace(env.appUrl, api.base) : `${api.base}${url}`);
const oldUrl = (org, token) => `${env.appUrl}/uploads/creative-references/reference-${org}-${token}-0.png`;
const putOld = (org, token) => { fs.mkdirSync(OPEN, { recursive: true }); fs.writeFileSync(path.join(OPEN, `reference-${org}-${token}-0.png`), png); return oldUrl(org, token); };
const creative = (org, values) => Creative.create({ organizationId: org, creativeType: 'social_post', prompt: 'x', aspectRatio: '1:1', status: 'completed', imageUrl: 'https://img.example.test/a.png', ...values });

before(async () => { api = await start(); png = await sharp({ create: { width: 32, height: 32, channels: 3, background: '#a33' } }).png().toBuffer(); });
beforeEach(async () => { ws = await h.makeWorkspace(); other = await h.makeWorkspace(); made.add(ws.org); made.add(other.org); });
afterEach(() => { while (undo.length) { const [o, k, v] = undo.pop(); o[k] = v; } });
after(async () => { for (const org of made) fs.rmSync(path.join(KEPT, String(org)), { recursive: true, force: true }); await api.close(); await h.sequelize.close(); });

// every text or JSON column of the whole database
const findEverywhere = async (text) => {
  const [cols] = await h.sequelize.query("SELECT c.table_name t, c.column_name c FROM information_schema.columns c JOIN information_schema.tables b USING (table_schema, table_name) WHERE c.table_schema = DATABASE() AND b.table_type = 'BASE TABLE' AND c.data_type IN ('varchar','text','mediumtext','longtext','json')");
  const hits = [];
  for (const { t, c } of cols) { const [[{ n }]] = await h.sequelize.query(`SELECT COUNT(*) n FROM \`${t}\` WHERE CAST(\`${c}\` AS CHAR) LIKE ?`, { replacements: [`%${text}%`] }); if (Number(n)) hits.push(`${t}.${c}`); }
  return hits;
};

describe('a new upload', () => {
  const generate = async () => {
    const sent = [];
    stub(imageProvider, 'generateImage', async (r) => { sent.push(r); return png; });
    stub(ai, 'generateText', async () => '{}');
    stub(axios, 'get', async () => ({ data: png }));
    const upload = { buffer: png, mimetype: 'image/png', originalname: 'p.png', size: png.length };
    const [c] = await creatives.generateCreative(ws.org, ws.owner.id, { creativeType: 'social_post', prompt: 'a bottle', includeLogo: false, referenceRoles: ['product_identity', 'model_identity'] }, [upload, upload], { candidates: 1 });
    return { c, sent };
  };

  test('is not in the public folder, is not named by a public address anywhere, and still reaches the image model', async () => {
    const { c, sent } = await generate();
    assert.equal(c.status, 'completed', c.errorMessage);
    const refs = c.referenceManifest.references.map((r) => r.sourceUrl);
    for (const ref of refs) assert.match(ref, new RegExp(`^private:creative-references/${ws.org}/reference-`));
    assert.ok(!fs.existsSync(OPEN) || !fs.readdirSync(OPEN).some((f) => f.startsWith(`reference-${ws.org}-`)));
    assert.deepEqual(await findEverywhere('uploads/creative-references'), []);
    assert.equal(sent[0].referenceImages.length, 2); assert.ok(sent[0].referenceImages.every((r) => r.buffer.equals(png)));
    for (const ref of refs) assert.equal((await file(`/uploads/${ref.slice(8)}`)).status, 404);
  });

  test('can be used again for a regeneration, by its own business only', async () => {
    const { c, sent } = await generate();
    assert.equal((await creatives.regenerateCreative(ws.org, ws.owner.id, c.id)).status, 'completed');
    assert.ok(sent[1].referenceImages[0].buffer.equals(png));
    const ref = c.referenceImageUrls[0];
    await assert.rejects(references.read(other.org, ref), { code: 'NOT_FOUND' });
    assert.equal(references.show(other.org, ref), null);
    const stolen = await creative(other.org, { referenceImageUrls: [ref] });
    assert.equal((await creatives.regenerateCreative(other.org, other.owner.id, stolen.id)).status, 'failed');
    assert.equal(sent.length, 2, 'nothing was sent to the image model');
  });
});

describe('looking at a photo', () => {
  test('the link works for its business, as a picture, and not without a signature, for another business, or later', async () => {
    const ref = await references.save(ws.org, png, 'image/png', 0);
    const url = references.show(ws.org, ref);
    const r = await file(url);
    assert.deepEqual([r.status, r.headers.get('content-type'), r.headers.get('cross-origin-resource-policy')], [200, 'image/png', 'cross-origin']);
    assert.match(r.headers.get('cache-control'), /private/);
    assert.ok(Buffer.from(await r.arrayBuffer()).equals(png));
    assert.equal((await file(url.split('?')[0])).status, 403);
    assert.equal((await file(url.replace(`/organizations/${ws.org}/`, `/organizations/${other.org}/`))).status, 403);
    const key = ref.slice(8); const { exp, sig } = signAssetAccess(other.org, key); // even a properly signed link of another business
    assert.equal((await file(`/api/v1/organizations/${other.org}/private-assets/${encodeURIComponent(key)}?exp=${exp}&sig=${sig}`)).status, 404);
    const now = Date.now; stub(Date, 'now', () => now() + 61 * 60000);
    assert.equal((await file(url)).status, 403);
  });

  test('a carousel sends its product photo as such a link, and its other references not at all', async () => {
    const ref = await references.save(ws.org, png, 'image/png', 'c'); const model = await references.save(ws.org, png, 'image/png', 'c0');
    const c = await Carousel.create({ organizationId: ws.org, topic: 't', status: 'completed', slides: [], plan: { productPhotoUrl: ref, references: [{ role: 'model_identity', url: model, mimeType: 'image/png' }] } });
    const text = JSON.stringify((await api.call('GET', `/organizations/${ws.org}/carousels`, { token: ws.owner.token })).json);
    assert.ok(!text.includes('private:') && !text.includes(model.slice(8)));
    const shown = JSON.parse(text).data; const plan = (shown.carousels || shown).find((x) => x.id === c.id).plan;
    assert.equal((await file(plan.productPhotoUrl)).status, 200);
    assert.deepEqual(plan.references, [{ role: 'model_identity', mimeType: 'image/png' }]);
    await c.reload(); assert.equal(c.plan.productPhotoUrl, ref, 'what is stored did not change');
    const shop = await Carousel.create({ organizationId: ws.org, topic: 't', plan: { productPhotoUrl: 'https://shop.test/p.png' } });
    assert.equal(shop.toJSON().plan.productPhotoUrl, 'https://shop.test/p.png');
  });
});

describe('photos saved before', () => {
  test('are not served from the public folder, however the address is written, and other uploads still are', async () => {
    const url = putOld(ws.org, 'aa11'); const name = path.basename(url);
    for (const p of ['creative-references', '%63reative-references', 'creative%2Dreferences', '/creative-references', 'x/../creative-references', 'x/%2e%2e/creative-references', './creative-references', 'CREATIVE-REFERENCES']) {
      assert.equal(asksForReferences(`/${p}/${name}`), true, p);
      const res = await new Promise((resolve, reject) => require('http').get({ host: '127.0.0.1', port: new URL(api.base).port, path: `/uploads/${p}/${name}` }, resolve).on('error', reject)); // raw: fetch would tidy the address
      res.resume(); assert.equal(res.statusCode, 404, p);
    }
    fs.mkdirSync(path.join(ROOT, 'uploads', 'misc'), { recursive: true }); fs.writeFileSync(path.join(ROOT, 'uploads', 'misc', 'creative-references.png'), png);
    try { assert.equal((await file('/uploads/misc/creative-references.png')).status, 200); } finally { fs.rmSync(path.join(ROOT, 'uploads', 'misc', 'creative-references.png')); }
    await references.secureAll();
  });

  test('are moved with everything that names them; nothing else in the row changes, and running again does nothing', async () => {
    const [a, b, deleted] = [putOld(ws.org, 'bb22'), putOld(ws.org, 'cc33'), putOld(ws.org, 'dd44')]; // the last one's picture was deleted
    const shop = 'https://shop.test/p.png';
    const c = await creative(ws.org, { referenceImageUrls: [a, shop], referenceManifest: { references: [{ role: 'product_identity', sourceUrl: a }, { role: 'scene', sourceUrl: b }], lastRevision: { references: [{ sourceUrl: a }] }, placement: { chosen: 'hero' } } });
    const k = await Carousel.create({ organizationId: ws.org, topic: 't', plan: { productPhotoUrl: b, references: [{ role: 'model_identity', url: a }], slides: [{ headline: 'H' }] } });
    await h.sequelize.query("UPDATE creatives SET updated_at = '2026-01-02 03:04:05' WHERE id = ?", { replacements: [c.id] });
    assert.ok((await readiness.dataFindings()).some((i) => i.id === 'reference-photos'));

    const r = await references.secureAll();
    assert.ok(r.files >= 3 && r.rows >= 2); assert.equal(r.left, 0);
    const to = (u) => `private:creative-references/${ws.org}/${path.basename(u)}`;
    await c.reload(); await k.reload();
    assert.deepEqual(c.referenceImageUrls, [to(a), shop]);
    assert.deepEqual(c.referenceManifest, { references: [{ role: 'product_identity', sourceUrl: to(a) }, { role: 'scene', sourceUrl: to(b) }], lastRevision: { references: [{ sourceUrl: to(a) }] }, placement: { chosen: 'hero' } });
    assert.deepEqual(k.plan, { productPhotoUrl: to(b), references: [{ role: 'model_identity', url: to(a) }], slides: [{ headline: 'H' }] });
    assert.equal(c.updatedAt.toISOString(), '2026-01-02T03:04:05.000Z');
    for (const u of [a, b, deleted]) { assert.ok(!fs.existsSync(path.join(OPEN, path.basename(u)))); assert.ok(fs.existsSync(path.join(KEPT, String(ws.org), path.basename(u)))); assert.equal((await file(u)).status, 404); }
    assert.deepEqual(await findEverywhere('uploads/creative-references'), []);
    assert.deepEqual(await references.secureAll(), { files: 0, rows: 0, left: 0 });
    assert.ok(!(await readiness.dataFindings()).some((i) => i.id === 'reference-photos'));
  });

  test('can be used before they are moved, and a missing one is left alone and reported', async () => {
    const early = putOld(ws.org, 'ee55');
    const got = await references.read(ws.org, early);
    assert.ok(got.buffer.equals(png)); assert.equal(got.mimeType, 'image/png');
    assert.ok(!fs.existsSync(path.join(OPEN, path.basename(early))), 'using it moved it');
    await assert.rejects(references.read(other.org, early), { code: 'NOT_FOUND' });
    const lost = await creative(ws.org, { referenceImageUrls: [oldUrl(ws.org, 'ff66')] });
    assert.equal((await references.secureAll()).left, 1);
    await lost.reload(); assert.deepEqual(lost.referenceImageUrls, [oldUrl(ws.org, 'ff66')]);
    await lost.destroy();
  });
});

describe('on Cloudinary', () => {
  before(() => { cloudinary.config({ cloud_name: 'demo' }); });
  const url = (org) => `https://res.cloudinary.com/demo/image/upload/v1712/ai-marketing-platform/creative-references/reference-${org}-ab12-0.png`;
  test('an old photo becomes an authenticated one, its old address is withdrawn, and the browser never gets Cloudinary’s own link', async () => {
    const renamed = []; const fetched = [];
    stub(cloudinary.uploader, 'rename', async (...a) => { renamed.push(a); });
    stub(axios, 'get', async (u) => { fetched.push(u); return { data: png }; });
    const c = await creative(ws.org, { referenceImageUrls: [url(ws.org)] });
    assert.equal((await references.secureAll()).rows, 1);
    const key = `ai-marketing-platform/creative-references/${ws.org}/reference-${ws.org}-ab12-0`;
    assert.deepEqual(renamed, [[`ai-marketing-platform/creative-references/reference-${ws.org}-ab12-0`, key, { resource_type: 'image', type: 'upload', to_type: 'authenticated', invalidate: true }]]);
    await c.reload(); assert.deepEqual(c.referenceImageUrls, [`private:${key}`]);
    const shown = references.show(ws.org, c.referenceImageUrls[0]);
    assert.ok(shown.startsWith(env.appUrl));
    const r = await file(shown);
    assert.deepEqual([r.status, r.redirected], [200, false]);
    assert.match(fetched[0], /\/image\/authenticated\/s--/);
  });

  test('moved already, missing, and a refusal are told apart', async () => {
    const fail = (code) => async () => { throw { http_code: code, message: 'no' }; }; // eslint-disable-line no-throw-literal
    stub(cloudinary.uploader, 'rename', fail(404)); stub(cloudinary.api, 'resource', async () => ({}));
    assert.equal(await cloud.moveToPrivate('a', 'b'), true);
    stub(cloudinary.api, 'resource', fail(404));
    assert.equal(await cloud.moveToPrivate('a', 'b'), false);
    stub(cloudinary.uploader, 'rename', fail(500));
    await assert.rejects(cloud.moveToPrivate('a', 'b'));
    const c = await creative(ws.org, { referenceImageUrls: [url(ws.org)] });
    const quiet = console.error; console.error = () => {};
    try { assert.equal((await references.secureAll()).left, 1); } finally { console.error = quiet; }
    await c.reload(); assert.deepEqual(c.referenceImageUrls, [url(ws.org)], 'not changed until the photo really moved');
    await c.destroy();
  });
});

describe('deleting a picture', () => {
  const at = (ref) => path.join(ROOT, 'private-uploads', ref.slice(8));
  const save = (org = ws.org, label = 0) => references.save(org, png, 'image/png', label);
  const remove = (kind, id, w = ws) => api.call('DELETE', `/organizations/${w.org}/${kind}/${id}`, { token: w.owner.token });
  const fine = (r) => assert.ok(r.status < 300, JSON.stringify(r.json));

  test('deletes the photos uploaded for it, every one it names, and the link stops working', async () => {
    const [product, model, later] = [await save(), await save(), await save()];
    const c = await creative(ws.org, { referenceImageUrls: [product], referenceManifest: { references: [{ role: 'product_identity', sourceUrl: product }, { role: 'model_identity', sourceUrl: model }], lastRevision: { references: [{ sourceUrl: later }] } } });
    const url = references.show(ws.org, model); assert.equal((await file(url)).status, 200);
    fine(await remove('creatives', c.id));
    for (const ref of [product, model, later]) assert.ok(!fs.existsSync(at(ref)), ref);
    assert.equal((await file(url)).status, 404);
  });

  test('a photo shared by several candidates stays until the last of them is deleted, also when they go at the same moment', async () => {
    const shared = await save(); const own = await save();
    const [a, b, c, d] = await Promise.all([[shared, own], [shared], [shared], [shared]].map((refs) => creative(ws.org, { referenceImageUrls: refs })));
    fine(await remove('creatives', a.id)); assert.ok(fs.existsSync(at(shared))); assert.ok(!fs.existsSync(at(own)));
    fine(await remove('creatives', b.id)); assert.ok(fs.existsSync(at(shared)));
    (await Promise.all([remove('creatives', c.id), remove('creatives', d.id)])).forEach(fine);
    assert.ok(!fs.existsSync(at(shared)));
  });

  test('carousels too, and a photo used by both kinds is kept for the one that is left', async () => {
    const [both, model] = [await save(ws.org, 'c'), await save(ws.org, 'c0')];
    const k = await Carousel.create({ organizationId: ws.org, topic: 't', plan: { productPhotoUrl: both, references: [{ role: 'model_identity', url: model }] } });
    const c = await creative(ws.org, { referenceManifest: { references: [{ role: 'product_identity', sourceUrl: both }] } });
    fine(await remove('carousels', k.id)); assert.ok(fs.existsSync(at(both))); assert.ok(!fs.existsSync(at(model)));
    fine(await remove('creatives', c.id)); assert.ok(!fs.existsSync(at(both)));
  });

  test('never touches catalogue photos, another business’s photos, or anything when the person may not delete', async () => {
    const shop = path.join(ROOT, 'uploads', 'products', `keep-${h.unique()}.png`); fs.mkdirSync(path.dirname(shop), { recursive: true }); fs.writeFileSync(shop, png);
    const [theirs, mine] = [await save(other.org), await save()];
    const c = await creative(ws.org, { referenceImageUrls: [`${env.appUrl}/uploads/products/${path.basename(shop)}`, theirs, `private:creative-references/${ws.org}/..`, 'https://shop.test/p.png'] });
    fine(await remove('creatives', c.id));
    assert.ok(fs.existsSync(shop)); assert.ok(fs.existsSync(at(theirs))); fs.rmSync(shop);
    const kept = await creative(ws.org, { referenceImageUrls: [mine] }); const viewer = await ws.withRole('viewer');
    assert.equal((await api.call('DELETE', `/organizations/${ws.org}/creatives/${kept.id}`, { token: viewer.token })).status, 403);
    assert.equal((await remove('creatives', kept.id, other)).status, 404);
    assert.ok(fs.existsSync(at(mine)));
  });

  test('a photo still waiting in the old public folder goes too; storage trouble is logged and does not undo the deletion', async () => {
    const old = putOld(ws.org, 'ab77'); const c = await creative(ws.org, { referenceImageUrls: [old] });
    fine(await remove('creatives', c.id)); assert.ok(!fs.existsSync(path.join(OPEN, path.basename(old))));
    const ref = await save(); const d = await creative(ws.org, { referenceImageUrls: [ref] }); const lines = [];
    stub(storage, 'removePrivate', async () => { throw new Error('disk'); }); stub(console, 'error', (l) => lines.push(String(l)));
    fine(await remove('creatives', d.id));
    assert.equal(await Creative.findByPk(d.id), null); assert.ok(lines.some((l) => /reference_photo_not_deleted/.test(l) && l.includes(ref.slice(8))));
  });

  test('deleting the first candidate while the next is being made does not leave the next without its photo', async () => {
    stub(ai, 'generateText', async () => '{}'); stub(axios, 'get', async () => ({ data: png })); stub(imageProvider, 'generateImage', async () => png);
    const real = Creative.create; let count = 0;
    stub(Creative, 'create', async function create(...a) { count += 1; if (count === 2) { const first = await Creative.findOne({ where: { organizationId: ws.org } }); fine(await remove('creatives', first.id)); assert.ok(!fs.existsSync(at(first.referenceImageUrls[0]))); } return real.apply(this, a); });
    const upload = { buffer: png, mimetype: 'image/png', originalname: 'p.png', size: png.length };
    const out = await creatives.generateCreative(ws.org, ws.owner.id, { creativeType: 'social_post', prompt: 'a bottle', includeLogo: false, referenceRoles: ['product_identity'] }, [upload], { candidates: 2 });
    const second = out.find((c) => c.id === Math.max(...out.map((x) => x.id)));
    assert.ok(fs.existsSync(at(second.referenceImageUrls[0])));
    assert.equal((await creatives.regenerateCreative(ws.org, ws.owner.id, second.id)).status, 'completed');
  });

  test('on Cloudinary the authenticated picture is destroyed and withdrawn from delivery', async () => {
    const calls = []; let answer = 'ok'; stub(cloudinary.uploader, 'destroy', async (...a) => { calls.push(a); return { result: answer }; });
    const key = `ai-marketing-platform/creative-references/${ws.org}/reference-${ws.org}-cd34-0`;
    fine(await remove('creatives', (await creative(ws.org, { referenceImageUrls: [`private:${key}`] })).id));
    assert.deepEqual(calls, [[key, { resource_type: 'image', type: 'authenticated', invalidate: true }]]);
    answer = 'not found'; await cloud.removePrivate('x'); answer = 'error'; await assert.rejects(cloud.removePrivate('x'));
  });
});
