import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const u = await import('../src/utils/productImages.js');
const SRC = join(import.meta.dirname, '..', 'src');
const read = (p) => readFileSync(join(SRC, p), 'utf8');

describe('picture checks', () => {
  test('type and size', () => {
    assert.equal(u.imageProblem({ type: 'image/png', size: 1000 }), '');
    assert.match(u.imageProblem({ type: 'application/pdf', size: 10 }), /PNG, JPG or WebP/);
    assert.match(u.imageProblem({ type: 'image/jpeg', size: 9 * 1024 * 1024 }), /over 8 MB/);
    assert.equal(u.imageProblem(null), '');
  });
});

describe('what the form sends for variants', () => {
  const file = { name: 'red.png' };
  test('blank rows are dropped; numbers are numbers; a new picture waits for upload', () => {
    const sent = u.variantPayload([{ name: ' ', price: '' }, { id: 4, name: 'Red', price: '12.5', inventory: '', imageUrl: 'https://x/red.png', imageFile: null }, { name: 'Blue', price: '', inventory: '3', imageUrl: 'https://x/old.png', imageFile: file }]);
    assert.equal(sent.length, 2);
    assert.deepEqual(sent[0], { id: 4, name: 'Red', price: 12.5, inventory: null, imageUrl: 'https://x/red.png', imageFile: null });
    assert.equal(sent[1].imageUrl, '', 'a replaced picture sends no old address'); assert.equal(sent[1].imageFile, file); assert.equal('id' in sent[1], false);
  });
  test('a removed picture is sent as an empty address', () => { assert.equal(u.variantPayload([{ id: 1, name: 'A', imageUrl: '', imageFile: null }])[0].imageUrl, ''); });
  test('files never go to the server', () => {
    const out = u.withoutFiles(u.variantPayload([{ name: 'A', imageFile: file }]));
    assert.equal('imageFile' in out[0], false);
  });
});

describe('which picture goes to which saved variant', () => {
  const f = (n) => ({ name: n });
  test('a new product: every variant is new, matched in order', () => {
    const sent = [{ name: 'Red', imageFile: f('r') }, { name: 'Green' }, { name: 'Blue', imageFile: f('b') }];
    const saved = [{ id: 11 }, { id: 12 }, { id: 13 }];
    assert.deepEqual(u.planVariantUploads(sent, [], saved), [{ variantId: 11, file: f('r') }, { variantId: 13, file: f('b') }]);
  });
  test('an edit: existing variants keep their ids, new ones take the new ids in order', () => {
    const sent = [{ id: 5, name: 'Old', imageFile: f('o') }, { name: 'New1', imageFile: f('n1') }, { id: 6, name: 'Old2' }, { name: 'New2', imageFile: f('n2') }];
    const saved = [{ id: 5 }, { id: 6 }, { id: 21 }, { id: 22 }];
    assert.deepEqual(u.planVariantUploads(sent, [5, 6], saved), [{ variantId: 5, file: f('o') }, { variantId: 21, file: f('n1') }, { variantId: 22, file: f('n2') }]);
  });
  test('a variant removed in the same save does not shift the others', () => {
    const sent = [{ id: 6, name: 'Keep', imageFile: f('k') }, { name: 'New', imageFile: f('n') }];
    assert.deepEqual(u.planVariantUploads(sent, [5, 6], [{ id: 6 }, { id: 30 }]), [{ variantId: 6, file: f('k') }, { variantId: 30, file: f('n') }]);
  });
  test('nothing chosen, nothing to upload', () => { assert.deepEqual(u.planVariantUploads([{ name: 'A' }], [], [{ id: 1 }]), []); });
});

describe('the screens use them', () => {
  test('the variant row has a picture slot, and the product form stages pictures when adding', () => {
    const ve = read('components/products/VariantEditor.js'); assert.match(ve, /ImagePick/); assert.match(ve, /imageFile/);
    const pf = read('components/products/ProductForm.js'); assert.match(pf, /StagedImages/); assert.match(pf, /variantPayload/); assert.match(pf, /stageImages/);
    assert.match(read('pages/products/new.js'), /stageImages/);
    assert.match(read('pages/products/new.js'), /planVariantUploads/); assert.match(read('pages/products/[id]/edit.js'), /planVariantUploads/);
  });
  test('the importer carries pictures and offers pasting details', () => {
    const ip = read('components/products/ProductImportPanel.js');
    assert.match(ip, /images: p\.images/); assert.match(ip, /imageUrl: v\.imageUrl/); assert.match(ip, /usePreviewProductImportTextMutation/);
    const api = read('store/api/productApi.js'); assert.match(api, /import-from-text/); assert.match(api, /variants\/\$\{variantId\}\/image/);
  });
});
