import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const f = await import('../src/utils/createFrom.js');
const SRC = join(import.meta.dirname, '..', 'src');
const read = (p) => readFileSync(join(SRC, p), 'utf8');
const lists = { products: [{ id: 7, name: 'Backpack' }], personas: [{ id: 3, name: 'Parents' }], pillars: [{ id: 5, name: 'Education' }] };

describe('the link to Create', () => {
  test('goes to the right kind with the item\'s id', () => {
    assert.equal(f.createFromHref('post', { productId: 7 }), '/content/library?type=posts&product=7');
    assert.equal(f.createFromHref('carousel', { personaId: 3 }), '/content/library?type=carousels&persona=3');
    assert.equal(f.createFromHref('video', { pillarId: 5 }), '/content/library?type=videos&pillar=5');
    assert.equal(f.createFromHref('post', { productId: 7, personaId: 3, pillarId: 5 }), '/content/library?type=posts&product=7&persona=3&pillar=5');
    assert.equal(f.createFromHref('post'), '/content/library?type=posts');
    assert.equal(f.createFromHref('post', { productId: 'x' }), '/content/library?type=posts');
  });
  test('three kinds are offered', () => assert.deepEqual(f.CREATE_KINDS.map((k) => k.type), ['post', 'carousel', 'video']));
});

describe('what the form takes from the address', () => {
  test('only the person\'s own products, audiences and pillars', () => {
    assert.deepEqual(f.prefillFromQuery({ product: '7', persona: '3', pillar: '5' }, lists), { productId: '7', personaId: '3', pillarId: '5' });
    assert.deepEqual(f.prefillFromQuery({ product: '7' }, lists), { productId: '7' });
    assert.equal(f.prefillFromQuery({ product: '999' }, lists), null);
    assert.equal(f.prefillFromQuery({ product: 'abc', persona: '-1', pillar: '0' }, lists), null);
    assert.deepEqual(f.prefillFromQuery({ product: ['7', '8'] }, lists), { productId: '7' });
    assert.equal(f.prefillFromQuery({}, lists), null); assert.equal(f.prefillFromQuery(null, lists), null);
    assert.deepEqual(f.prefillFromQuery({ product: '7', persona: '9' }, lists), { productId: '7' });
  });
  test('and the address is cleaned afterwards', () => {
    assert.equal(f.hasPrefillQuery({ type: 'posts', product: '7' }), true); assert.equal(f.hasPrefillQuery({ type: 'posts' }), false);
    assert.deepEqual(f.withoutPrefill({ type: 'posts', product: '7', persona: '3', pillar: '5' }), { type: 'posts' });
  });
  test('the note names what it started from', () => {
    assert.deepEqual(f.startedFromList({ product: { name: 'Backpack' }, persona: { name: 'Parents' } }), ['product Backpack', 'audience Parents']);
    assert.deepEqual(f.startedFromList({}), []);
  });
});

describe('where the links are', () => {
  test('products, audiences and pillars (lists and pages) and freshly imported products', () => {
    for (const [file, prop] of [['components/settings/panels/ProductsPanel.js', 'productId'], ['components/settings/panels/PersonasPanel.js', 'personaId'], ['pages/content-pillars/index.js', 'pillarId'], ['pages/products/[id]/edit.js', 'productId'], ['pages/personas/[id].js', 'personaId'], ['pages/content-pillars/[id].js', 'pillarId'], ['components/products/ProductImportPanel.js', 'productId']]) {
      assert.match(read(file), new RegExp(`<CreateForLinks ${prop}=`), file);
    }
  });
  test('the form reads them once, after its lists are known, and an idea picked first wins', () => {
    const flow = read('components/content/create/CreateFlow.js');
    assert.match(flow, /router\.isReady/); assert.match(flow, /!stored && hasPrefillQuery/); assert.match(flow, /settled\(personasQuery\)/); assert.match(flow, /withoutPrefill/);
    assert.match(read('components/content/create/DetailsStep.js'), /id="started-from"/);
  });
});
