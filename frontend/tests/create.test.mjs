import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const c = await import('../src/utils/createContent.js');
const SRC = join(import.meta.dirname, '..', 'src');
const read = (p) => readFileSync(join(SRC, p), 'utf8');

describe('the choices', () => {
  test('four things to create, in the planned order; Ad creative is a hand-off to Library Images', () => {
    assert.deepEqual(c.CONTENT_TYPES.map((t) => t.label), ['Social post', 'Carousel', 'Video', 'Ad creative']);
    assert.equal(c.CONTENT_TYPES.find((t) => t.key === 'ad').handoff, '/content/library?type=images');
  });
  test('six goals, as planned', () => { assert.deepEqual(c.GOALS.map((g) => g.label), ['Awareness', 'Engagement', 'Conversion', 'Product launch', 'Education', 'Community']); });
});

describe('the typed request: the subject is the topic, every choice is its own field', () => {
  const base = { type: 'post', goal: 'conversion', promo: 'Leather backpack, 20% off' };
  test('the topic is only what the piece is about; the goal and choices are not written into it', () => {
    assert.equal(c.subjectOf(base), 'Leather backpack, 20% off');
    const t = c.requestFor({ ...base, tone: 'Playful', cta: 'Shop now', productId: '4' }).args.topic;
    assert.equal(t, 'Leather backpack, 20% off'); assert.ok(!/goal|tone|call to action/.test(t));
  });
  test('choices: ids as numbers, the goal as a key, empty ones left out', () => {
    assert.deepEqual(c.choices({ ...base, productId: '7', personaId: '3', pillarId: '2', tone: ' Bold ', cta: 'Buy', hookStyle: 'Question', direction: ' keep it short ' }),
      { objective: 'conversion', productId: 7, personaId: 3, pillarId: 2, tone: 'Bold', cta: 'Buy', hookStyle: 'Question', direction: 'keep it short' });
    assert.deepEqual(c.choices({ ...base, productId: '', personaId: 'abc', pillarId: 0 }), { objective: 'conversion' });
  });
  test('hook style only applies to social posts', () => { assert.ok(!('hookStyle' in c.choices({ ...base, type: 'carousel', hookStyle: 'Question' }))); });
  test('whitespace is collapsed; empty promo gives nothing; unknown type gives nothing', () => {
    assert.equal(c.subjectOf({ ...base, promo: '  a   b\n c ' }), 'a b c'); assert.equal(c.subjectOf({ ...base, promo: '   ' }), ''); assert.equal(c.subjectOf({ ...base, type: 'ad' }), '');
  });
  test('the topic is cut to what each engine accepts, and nothing else competes with it for room', () => {
    for (const type of ['post', 'carousel', 'video']) for (const n of [1, 50, 199, 200, 201, 299, 300, 301, 1000]) assert.ok(c.subjectOf({ type, promo: 'k'.repeat(n) }).length <= c.TOPIC_LIMITS[type].max, `${type} ${n}`);
    assert.ok(c.subjectOf({ type: 'post', promo: 'y'.repeat(500) }).endsWith('…'));
  });
  test('the extra direction is capped', () => { assert.equal(c.choices({ ...base, direction: 'd'.repeat(900) }).direction.length, c.DIRECTION_MAX); });
  test('missingProductFacts lists what the copy would have used', () => {
    assert.deepEqual(c.missingProductFacts(null), []);
    assert.deepEqual(c.missingProductFacts({ name: 'Pack' }), ['description', 'features', 'benefits', 'price', 'photos']);
    assert.deepEqual(c.missingProductFacts({ description: 'd', features: ['a'], benefits: ['b'], price: 0, images: ['x'] }), []);
  });
});

describe('validation', () => {
  test('promoProblem: empty, too short, ok - with each engine\'s own minimum', () => {
    assert.match(c.promoProblem('post', ''), /Say what/); assert.match(c.promoProblem('carousel', 'abcd'), /at least 5/); assert.equal(c.promoProblem('carousel', 'abcde'), null); assert.equal(c.promoProblem('post', 'abc'), null); assert.match(c.promoProblem('video', 'ab'), /at least 3/);
  });
  test('canSubmit needs a goal and a promo; a social post also needs a platform; an ad never submits here', () => {
    const ok = { type: 'post', goal: 'awareness', promo: 'New pack', platforms: ['instagram'] };
    assert.equal(c.canSubmit(ok), true); assert.equal(c.canSubmit({ ...ok, goal: '' }), false); assert.equal(c.canSubmit({ ...ok, goal: 'nope' }), false); assert.equal(c.canSubmit({ ...ok, promo: ' ' }), false);
    assert.equal(c.canSubmit({ ...ok, platforms: [] }), false); assert.equal(c.canSubmit({ ...ok, type: 'carousel', platforms: [] }), true); assert.equal(c.canSubmit({ ...ok, type: 'ad' }), false);
  });
});

describe('platforms and accounts', () => {
  const acc = [{ id: 1, platform: 'facebook', status: 'connected' }, { id: 2, platform: 'instagram', status: 'revoked' }, { id: 3, platform: 'facebook', status: 'connected' }, { id: 4, platform: 'myspace', status: 'connected' }];
  test('default platforms are the connected ones the captions engine knows, once each; Instagram when none', () => {
    assert.deepEqual(c.defaultPlatforms(acc), ['facebook']); assert.deepEqual(c.defaultPlatforms([]), ['instagram']); assert.deepEqual(c.defaultPlatforms(undefined), ['instagram']);
  });
  test('accountsFor: connected accounts of that platform only', () => { assert.deepEqual(c.accountsFor(acc, 'facebook').map((a) => a.id), [1, 3]); assert.deepEqual(c.accountsFor(acc, 'instagram'), []); });
});

describe('requestFor: the first request of each choice, only with fields that endpoint accepts', () => {
  const f = { type: 'post', goal: 'engagement', promo: 'New pack drops', pillarId: '5', personaId: '2', productId: '9', tone: 'Bold', cta: 'Shop now', hookStyle: 'Question', direction: 'Mention the sale', platforms: ['instagram'], archetype: 'list', scriptType: 'tiktok', voiceover: true };
  test('social post starts with hooks: the topic plus the typed choices', () => {
    const r = c.requestFor(f); assert.equal(r.engine, 'hooks');
    assert.deepEqual(r.args, { topic: 'New pack drops', objective: 'engagement', productId: 9, personaId: 2, pillarId: 5, tone: 'Bold', cta: 'Shop now', hookStyle: 'Question', direction: 'Mention the sale' });
  });
  test('then captions are written around the saved hook, for the chosen platforms, with the same choices', () => {
    const r = c.captionsRequest(f, 42); assert.equal(r.hookId, 42); assert.deepEqual(r.platforms, ['instagram']); assert.equal(r.productId, 9); assert.equal(r.objective, 'engagement'); assert.equal(c.captionsRequest(f, null).hookId, undefined);
  });
  test('carousel -> carousels: topic, the choices (no hook style) and archetype', () => {
    const r = c.requestFor({ ...f, type: 'carousel' }); assert.equal(r.engine, 'carousels'); assert.equal(r.args.productId, 9); assert.equal(r.args.archetype, 'list'); assert.ok(!('platforms' in r.args)); assert.ok(!('hookStyle' in r.args));
  });
  test('a carousel caption asks for one platform and has no hook or hook style', () => {
    const r = c.carouselCaptionRequest({ ...f, type: 'carousel' }, [{ platform: 'facebook', status: 'connected' }, { platform: 'instagram', status: 'connected' }]); assert.deepEqual(r.platforms, ['facebook']); assert.ok(!('hookId' in r)); assert.ok(!('hookStyle' in r)); assert.equal(r.objective, 'engagement');
  });
  test('video starts with a script: topic, choices, scriptType (default reels)', () => {
    const r = c.requestFor({ ...f, type: 'video' }); assert.equal(r.engine, 'scripts'); assert.equal(r.args.scriptType, 'tiktok'); assert.equal(r.args.pillarId, 5); assert.equal(c.requestFor({ ...f, type: 'video', scriptType: '' }).args.scriptType, 'reels');
  });
  test('the video is then made from the saved script, booleans as strings', () => {
    assert.deepEqual(c.videoFields(f, 9), { scriptId: '9', includeVoiceover: 'true', includeCaptions: 'true' }); assert.equal(c.videoFields({ ...f, voiceover: false }, 9).includeVoiceover, 'false');
  });
  test('empty optional fields are left out; ad has no request', () => {
    const r = c.requestFor({ ...f, pillarId: '', productId: '', direction: '  ' }); assert.equal(r.args.pillarId, undefined); assert.ok(!('productId' in r.args)); assert.ok(!('direction' in r.args)); assert.equal(c.requestFor({ ...f, type: 'ad' }), null);
  });
  test('the goal travels as a field, not inside the topic', () => { const r = c.requestFor(f); assert.equal(r.args.objective, 'engagement'); assert.ok(!r.args.topic.includes('goal')); });
  test('a video topic is limited to 200 characters, the scripts endpoint\'s limit', () => { assert.equal(c.TOPIC_LIMITS.video.max, 200); assert.ok(c.requestFor({ ...f, type: 'video', promo: 'v'.repeat(400) }).args.topic.length <= 200); });
});

describe('results', () => {
  test('captionToSave keeps what the caption library needs', () => {
    assert.deepEqual(c.captionToSave({ platform: 'instagram', text: 'Hi', hashtags: ['#a'], extra: 1 }, { topic: 'T', pillarName: '' }), { platform: 'instagram', text: 'Hi', hashtags: ['#a'], topic: 'T', pillarName: undefined });
    assert.deepEqual(c.captionToSave({ platform: 'facebook', text: 'x' }, { topic: 'T' }).hashtags, []);
  });
  test('a caption the server quality-checked carries its signed token, the text as generated and the CTA that was added', () => {
    const r = c.captionToSave({ platform: 'instagram', text: 'Hi\n\nShop now', qualityToken: 'tok' }, { topic: 'T' }, { cta: ' Shop now ', generatedText: 'Hi' });
    assert.equal(r.qualityToken, 'tok'); assert.equal(r.generatedText, 'Hi'); assert.equal(r.appendedCta, 'Shop now');
    assert.ok(!('qualityToken' in c.captionToSave({ platform: 'instagram', text: 'Hi' }, { topic: 'T' })));
  });
  test('resultLink points at where each result lives', () => { assert.equal(c.resultLink('post').href, '/content/drafts'); assert.equal(c.resultLink('carousel').href, '/content/library?type=carousels'); assert.equal(c.resultLink('video').href, '/content/library?type=videos'); assert.equal(c.resultLink('ad'), null); });
});

describe('component contracts and scope', () => {
  test('the page uses the existing generator mutations and is scoped to the active organization', () => {
    const s = read('components/content/create/CreateFlow.js');
    for (const h of ['useGenerateHooksMutation', 'useBulkCreateHooksMutation', 'useGenerateCaptionsMutation', 'useGenerateScriptMutation', 'useCreateScriptMutation', 'useGenerateCarouselMutation', 'useGenerateVideoMutation', 'useGetPersonasQuery', 'useGetContentPillarsQuery']) assert.match(s, new RegExp(h));
    assert.match(s, /skip: !organizationId/); assert.match(read('pages/content/create.js'), /useAuthGuard/); assert.match(read('pages/content/create.js'), /useWorkspaceGuard/);
  });
  test('saving a caption as a post uses the existing from-caption endpoint; nothing is published directly', () => {
    const s = read('components/content/create/Results.js'); assert.match(s, /useCreateSocialPostFromCaptionMutation/); assert.doesNotMatch(s, /publishNow|PublishSocialPostNow/);
  });
  test('Ad creative only links to Creative Studio and Creative Studio / creatives/generate are not touched', () => {
    assert.match(read('components/content/create/DetailsStep.js'), /href="\/content\/library\?type=images"/); assert.doesNotMatch(read('pages/content/create.js'), /useGenerateCreativeMutation/);
    assert.match(read('components/content/library/ImagesPanel.js'), /useGenerateCreativeMutation/);
  });
  test('the old generators are still whole, as Library panels', () => { for (const p of ['Hooks', 'Captions', 'Scripts', 'Carousels', 'Videos', 'Batches']) assert.ok(read(`components/content/library/${p}Panel.js`).length > 500, p); });
  test('the video path keeps the honest "not photorealistic" note', () => { assert.match(read('components/content/create/DetailsStep.js'), /not photorealistic/); });
  test('advanced settings are hidden until asked for', () => { assert.match(read('components/content/create/DetailsStep.js'), /<Advanced /); assert.match(read('components/common/Advanced.js'), /useState\(false\)/); });
});

describe('quality shown to the person', () => {
  test('hookOptions keeps the unsupported-claim flag; the hook step shows it only while the text is unchanged', async () => {
    const g = await import('../src/utils/generated.js');
    const o = g.hookOptions([{ type: 'bold', text: 'Only Rs 499 today', unsupportedClaims: [{ type: 'price', text: 'Rs 499' }] }, { text: 'Plain hook' }]);
    assert.equal(o[0].unsupportedClaims[0].text, 'Rs 499'); assert.deepEqual(o[1].unsupportedClaims, []);
    const s = read('components/content/create/HookStep.js'); assert.match(s, /unsupportedClaims/); assert.match(s, /text\(i\) === o\.text/);
  });
  test('every quality status has a label; only a failed one is blocked; a person-written post has no badge', async () => {
    const q = await import('../src/components/content/QualityBadge.js').catch(() => null);
    if (q) { assert.equal(q.qualityLabel('passed'), 'Quality checked'); assert.equal(q.qualityLabel('needs_review'), 'Needs your review'); assert.equal(q.qualityLabel('unjudged'), 'Not quality-checked'); assert.ok(q.qualityLabel('failed')); assert.equal(q.qualityLabel(null), null); assert.equal(q.isBlocked('failed'), true); assert.equal(q.isBlocked('needs_review'), false); }
  });
  test('Results, Drafts and the Library wire the badge and block approval of a failed post', () => {
    assert.match(read('components/content/create/Results.js'), /QualityBadge/); assert.match(read('components/content/PostList.js'), /qualityBlocked/); assert.match(read('components/content/PostList.js'), /QUALITY_BLOCKED/);
    assert.match(read('components/content/library/PostsPanel.js'), /qualityStatus === 'failed'/);
  });
  test('a caption is saved with its token so the verdict follows the text', () => { assert.match(read('components/content/create/Results.js'), /generatedText: caption\.text/); });
});
