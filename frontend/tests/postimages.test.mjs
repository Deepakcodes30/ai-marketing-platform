import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const c = await import('../src/utils/createContent.js');
const g = await import('../src/utils/generated.js');
const SRC = join(import.meta.dirname, '..', 'src');
const read = (p) => readFileSync(join(SRC, p), 'utf8');
const img = (name = 'a.png') => ({ name, size: 1000, type: 'image/png' });
const vid = () => ({ name: 'a.mp4', size: 5000, type: 'video/mp4' });
const form = (o = {}) => ({ type: 'post', goal: 'conversion', promo: 'Our new leather backpack', mediaUse: 'reference', platforms: ['instagram'], ...o });
const withPhotos = { id: 4, name: 'Trail Pack', images: ['https://x/p.png'] };

describe('how uploaded images are used', () => {
  test('by default they are a reference: for a post and for a carousel (one image is enough there)', () => {
    assert.equal(c.effectiveUse('post', [img()], 'reference'), 'reference'); assert.equal(c.effectiveUse('carousel', [img()], 'reference'), 'reference');
    assert.equal(c.effectiveUse('post', [img()], 'asis'), 'asis'); assert.equal(c.effectiveUse('video', [vid()], 'reference'), 'asis'); assert.equal(c.effectiveUse('post', [vid()], 'reference'), 'asis');
    assert.equal(c.mediaProblem('carousel', [img()], 'reference'), null); assert.match(c.mediaProblem('carousel', [img()], 'asis'), /at least 2/);
  });
  test('up to 3 reference images', () => { assert.equal(c.mediaProblem('post', [img(), img(), img()], 'reference'), null); assert.match(c.mediaProblem('post', [img(), img(), img(), img()], 'reference'), /up to 3 reference/); assert.equal(c.mediaProblem('post', [img(), img(), img(), img()], 'asis'), null); });
  test('a carousel from reference images is generated; from images "as they are" only the caption is written', () => {
    const f = form({ type: 'carousel' });
    assert.equal(c.requestFor(f, [img()]).engine, 'carousels'); assert.equal(c.usesOwnMedia('carousel', [img()], 'reference'), false);
    assert.equal(c.requestFor({ ...f, mediaUse: 'asis' }, [img(), img()]).engine, 'captions'); assert.equal(c.usesOwnMedia('carousel', [img(), img()], 'asis'), true);
    assert.deepEqual(c.referenceFilesFor(f, [img()]).length, 1); assert.deepEqual(c.referenceFilesFor({ ...f, mediaUse: 'asis' }, [img()]), []);
  });
  test('a video is always used as it is', () => { assert.equal(c.requestFor({ ...form({ type: 'video' }), mediaUse: 'reference' }, [vid()]).engine, 'captions'); });
  test('a form with one reference image can be submitted, a post too', () => { assert.equal(c.canSubmit(form({ type: 'carousel' }), [img()]), true); assert.equal(c.canSubmit(form({ type: 'carousel', mediaUse: 'asis' }), [img()]), false); });
});

describe('the finished image for a post', () => {
  test('what it is made from, in order: picked content, uploaded reference, your own media, the product photo, nothing', () => {
    assert.deepEqual(c.postImagePlan({ form: form(), product: withPhotos, media: [img()] }).mode, 'reference');
    assert.equal(c.postImagePlan({ form: form({ mediaUse: 'asis' }), product: withPhotos, media: [img()] }).mode, 'asis');
    assert.equal(c.postImagePlan({ form: form(), product: withPhotos, media: [] }).mode, 'product');
    assert.equal(c.postImagePlan({ form: form(), product: { id: 5, name: 'Bare', images: [] }, media: [] }).mode, 'nophoto');
    assert.equal(c.postImagePlan({ form: form(), product: null, media: [] }).mode, 'nophoto');
    assert.equal(c.postImagePlan({ form: form(), product: withPhotos, media: [], source: { type: 'creative', id: '9' } }).mode, 'existing');
    assert.equal(c.postImagePlan({ form: form({ makeImage: false }), product: withPhotos, media: [] }).mode, 'off');
    assert.equal(c.postImagePlan({ form: form({ type: 'carousel' }), product: withPhotos }).mode, 'none');
    assert.equal(c.postImagePlan({ form: form(), product: null, media: [vid()] }).mode, 'asis', 'a video is posted as it is');
  });
  test('every case says what will happen', () => { for (const mode of ['reference', 'asis', 'existing', 'off', 'nophoto']) assert.ok(c.postImageNote({ mode }).length > 10, mode); assert.match(c.postImageNote({ mode: 'product', product: withPhotos }), /Trail Pack/); assert.match(c.postImageNote({ mode: 'nophoto' }), /product photo/); });
  test('the request: Creative Studio post pipeline, the hook as the headline, the product, the goal', () => {
    const r = c.postImageFields(form({ productId: '4', direction: 'Monsoon sale' }), { product: withPhotos, hookText: 'Your bag is badly balanced. Here is why.', pillarName: 'Education' });
    assert.equal(r.candidates, '1', 'one picture for one post: no extra pictures made unseen'); assert.equal(r.creativeType, 'social_post'); assert.equal(r.aspectRatio, '1:1'); assert.equal(r.useBriefPipeline, 'true'); assert.equal(r.productName, 'Trail Pack'); assert.equal(r.pillarName, 'Education');
    assert.equal(r.headline, 'Your bag is badly balanced.'); assert.match(r.prompt, /leather backpack/); assert.match(r.prompt, /Goal: drive sales/); assert.match(r.prompt, /Monsoon sale/); assert.ok(r.prompt.length <= 1000 && r.prompt.length >= 5);
  });
  test('a hook too long to read on a picture is left off it', () => { assert.equal(c.headlineFrom('x'.repeat(130)), ''); assert.equal(c.headlineFrom('  '), ''); assert.equal(c.headlineFrom('Short hook'), 'Short hook'); assert.ok(!('headline' in c.postImageFields(form(), { hookText: 'y'.repeat(200) }))); });
});

describe('a carousel result shows its pictures', () => {
  test('the cover, the slides and the closing slide, in order; a failed carousel is told apart', () => {
    const p = g.carouselParts({ coverImageUrl: 'https://i/0.png', coverHeadline: 'H', slides: [{ heading: 'a', imageUrl: 'https://i/1.png' }, { heading: 'b', imageUrl: 'https://i/2.png', isCta: true }], status: 'completed' });
    assert.deepEqual(p.images, ['https://i/0.png', 'https://i/1.png', 'https://i/2.png']); assert.equal(p.failed, false);
    const f = g.carouselParts({ status: 'failed', errorMessage: 'Out of memory' }); assert.equal(f.failed, true); assert.equal(f.errorMessage, 'Out of memory'); assert.deepEqual(f.images, []);
    assert.deepEqual(g.carouselParts(null).images, []);
  });
});

describe('the screens use them', () => {
  test('the Create flow makes the image after the captions, without holding them back, and shows what happened', () => {
    const f = read('components/content/create/CreateFlow.js');
    assert.match(f, /useGenerateCreativeMutation/); assert.match(f, /makeImage\(text\)/); assert.match(f, /postImageFields/); assert.match(f, /referenceImages/); assert.match(f, /imageRun/);
    assert.match(f, /referenceFilesFor\(form, media\)/); assert.match(f, /made\.failed/);
    const r = read('components/content/create/Results.js');
    for (const k of ['making', 'nophoto', 'removed', 'failed', 'done']) assert.match(r, new RegExp(`data-image-status="${k}"`), k);
    assert.match(r, /id="carousel-images"/); assert.match(r, /imageSource/); assert.match(r, /Waiting for the image/);
  });
  test('the form offers the choice and the tick', () => {
    const m = read('components/content/create/MediaUpload.js'); assert.match(m, /data-media-use/); assert.match(m, /Make a new image from it/); assert.match(m, /Design the slides around it/);
    const d = read('components/content/create/DetailsStep.js'); assert.match(d, /id="make-image"/); assert.match(d, /id="post-image-note"/);
  });
  test('the carousel request carries the reference files as multipart', () => { const a = read('store/api/carouselApi.js'); assert.match(a, /referenceImages/); assert.match(a, /FormData/); });
});
