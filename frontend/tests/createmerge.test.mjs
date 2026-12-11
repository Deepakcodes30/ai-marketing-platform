import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const c = await import('../src/utils/createContent.js');
const qc = await import('../src/utils/quickCreate.js');
const SRC = join(import.meta.dirname, '..', 'src');
const read = (p) => readFileSync(join(SRC, p), 'utf8');
const img = (name = 'a.png', size = 1000, type = 'image/png') => ({ name, size, type });
const vid = (name = 'a.mp4', type = 'video/mp4') => ({ name, size: 5000, type });

describe('your own media: what is allowed for each kind', () => {
  test('media is optional everywhere', () => { for (const t of ['post', 'carousel', 'video']) assert.equal(c.mediaProblem(t, []), null); });
  test('a post: one image, several images, or one video', () => {
    assert.equal(c.mediaProblem('post', [img()]), null); assert.equal(c.mediaProblem('post', [img(), img(), img()]), null); assert.equal(c.mediaProblem('post', [vid()]), null);
    assert.match(c.mediaProblem('post', [vid(), vid()]), /one video/i); assert.match(c.mediaProblem('post', [vid(), img()]), /not both/i);
    assert.match(c.mediaProblem('post', Array.from({ length: 11 }, () => img())), /up to 10/i);
  });
  test('a carousel needs at least two images and no video', () => {
    assert.match(c.mediaProblem('carousel', [img()]), /at least 2/); assert.equal(c.mediaProblem('carousel', [img(), img()]), null); assert.match(c.mediaProblem('carousel', [vid()]), /images/i);
  });
  test('a video needs exactly one video file', () => { assert.equal(c.mediaProblem('video', [vid()]), null); assert.match(c.mediaProblem('video', [img()]), /video file/i); });
  test('wrong file types and large images are named', () => {
    assert.match(c.mediaProblem('post', [{ name: 'a.gif', size: 10, type: 'image/gif' }]), /PNG, JPG or WebP/);
    assert.match(c.mediaProblem('post', [img('big.png', 6 * 1024 * 1024)]), /5 MB/);
  });
  test('a problem stops the form from being submitted, no media does not', () => {
    const ok = { type: 'carousel', goal: 'awareness', promo: 'Our new backpack', platforms: [] };
    assert.equal(c.canSubmit(ok), true); assert.equal(c.canSubmit(ok, []), true); assert.equal(c.canSubmit(ok, [img(), img()]), true); assert.equal(c.canSubmit(ok, [img()]), false);
  });
});

describe('what media changes about the request', () => {
  const form = { type: 'carousel', goal: 'awareness', promo: 'Our new backpack', platforms: [], cta: 'Shop now' };
  test('no media: the generators run exactly as before', () => {
    assert.equal(c.requestFor(form).engine, 'carousels'); assert.equal(c.requestFor({ ...form, type: 'video' }).engine, 'scripts'); assert.equal(c.requestFor({ ...form, type: 'post' }).engine, 'hooks');
  });
  test('own images or video for a carousel or video: only a caption is written', () => {
    assert.equal(c.requestFor(form, [img(), img()]).engine, 'captions'); assert.equal(c.requestFor({ ...form, type: 'video' }, [vid()]).engine, 'captions');
    assert.equal(c.usesOwnMedia('carousel', [img(), img()]), true); assert.equal(c.usesOwnMedia('video', []), false);
  });
  test('a post keeps its own flow (hook, then caption) with media attached to it', () => { assert.equal(c.requestFor({ ...form, type: 'post' }, [img()]).engine, 'hooks'); assert.equal(c.usesOwnMedia('post', [img()]), false); });
  test('the caption request uses the chosen platforms, else the first connected one', () => {
    const accounts = [{ platform: 'facebook', status: 'connected' }, { platform: 'instagram', status: 'connected' }];
    assert.deepEqual(c.ownMediaCaptionsRequest({ ...form, platforms: ['instagram'] }, accounts).platforms, ['instagram']);
    assert.deepEqual(c.ownMediaCaptionsRequest(form, accounts).platforms, ['facebook']);
    assert.equal(c.ownMediaCaptionsRequest(form, accounts).objective, 'awareness');
  });
});

describe('the carousel\'s look', () => {
  const base = { type: 'carousel', goal: 'awareness', promo: 'Our monsoon range', productId: '1' };
  test('left alone, nothing extra is sent (the product photo is on and the background is automatic)', () => {
    assert.deepEqual(c.carouselVisuals(base), {}); assert.equal('useProductPhoto' in c.requestFor({ ...base, backdrop: 'auto', useProductPhoto: true }).args, false);
  });
  test('turning the photo off is sent, but only when a product is chosen', () => {
    assert.equal(c.carouselVisuals({ ...base, useProductPhoto: false }).useProductPhoto, false); assert.deepEqual(c.carouselVisuals({ ...base, productId: '', useProductPhoto: false }), {});
  });
  test('the continuous background: Always and Never are sent, Auto is not', () => {
    assert.equal(c.carouselVisuals({ ...base, backdrop: 'always' }).useGeneratedBackdrop, true); assert.equal(c.carouselVisuals({ ...base, backdrop: 'never' }).useGeneratedBackdrop, false); assert.equal('useGeneratedBackdrop' in c.carouselVisuals({ ...base, backdrop: 'auto' }), false);
    assert.deepEqual(c.BACKDROPS.map((b) => b.label), ['Auto', 'Always', 'Never']);
  });
  test('only carousels carry them, and the form shows them', () => {
    assert.equal('useGeneratedBackdrop' in c.requestFor({ ...base, type: 'post', backdrop: 'always' }).args, false);
    const d = read('components/content/create/DetailsStep.js'); for (const l of ['Style of carousel', 'Continuous AI background', 'through the carousel']) assert.ok(d.includes(l), l);
  });
});

describe('where Create content leads', () => {
  test('each kind opens its tab of the Library', () => {
    assert.equal(c.createHref('post'), '/content/library?type=posts'); assert.equal(c.createHref('carousel'), '/content/library?type=carousels'); assert.equal(c.createHref('video'), '/content/library?type=videos'); assert.equal(c.createHref('ad'), '/content/library?type=images');
  });
  test('the global Create menu goes straight to those tabs', () => {
    assert.deepEqual(qc.QUICK_CREATE.filter((q) => q.key !== 'campaign').map((q) => q.href), ['/content/library?type=posts', '/content/library?type=carousels', '/content/library?type=videos']);
  });
  test('an old ?type= link still works', () => { assert.equal(qc.typeFromQuery('video'), 'video'); assert.equal(qc.typeFromQuery('nope'), null); });
});

describe('the pages', () => {
  test('Library Posts, Carousels and Videos show the Create form and keep the saved items under it', () => {
    for (const [file, type, list] of [['PostsPanel', 'post', 'Your posts'], ['CarouselsPanel', 'carousel', 'Your carousels'], ['VideosPanel', 'video', 'Your videos']]) {
      const s = read(`components/content/library/${file}.js`);
      assert.match(s, new RegExp(`<CreateFlow type="${type}" />`), file); assert.match(s, new RegExp(list), file);
      assert.doesNotMatch(s, /useGenerate(Carousel|Video)Mutation|useCreateSocialPostMutation/, `${file} has no second, older form`);
    }
  });
  test('each tab says how much is listed under the form and jumps to it', () => {
    for (const [file, id] of [['PostsPanel', 'your-posts'], ['CarouselsPanel', 'your-carousels'], ['VideosPanel', 'your-videos']]) { const t = read(`components/content/library/${file}.js`); assert.match(t, new RegExp(`<JumpToList href="#${id}"`), file); assert.match(t, new RegExp(`id="${id}"`), file); }
    assert.match(read('components/content/create/JumpToList.js'), /if \(!count\) return null/);
  });
  test('the Create content page only asks what to make, then opens the Library tab', () => {
    const s = read('pages/content/create.js'); assert.match(s, /router\.push\(createHref/); assert.doesNotMatch(s, /DetailsStep|Generate.*Mutation/); assert.match(s, /router\.replace\(createHref/);
  });
  test('the form is the same for all three kinds, with the media section in it', () => {
    const d = read('components/content/create/DetailsStep.js'); assert.match(d, /<MediaSection type=\{form\.type\}/); assert.match(d, /<Advanced /);
    assert.match(read('components/content/create/MediaUpload.js'), /id="media-section"/);
  });
  test('the library remounts when its tab changes, so one kind never shows another\'s form', () => { assert.match(read('pages/content/library.js'), /<Panel key=\{kind\.key\} \/>/); });
  test('a post is made from its caption with the files, through the same endpoint', () => {
    assert.match(read('store/api/socialPostApi.js'), /from-caption/); assert.match(read('store/api/socialPostApi.js'), /append\('media'/); assert.match(read('components/content/create/Results.js'), /files, sourceType/);
  });
});
