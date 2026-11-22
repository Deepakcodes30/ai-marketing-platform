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

describe('buildBrief', () => {
  const base = { type: 'post', goal: 'conversion', promo: 'Leather backpack, 20% off' };
  test('promoted text first, then the goal', () => { assert.equal(c.buildBrief(base), 'Leather backpack, 20% off (goal: drive sales or sign-ups)'); });
  test('optional extras are added only when set, in a fixed order', () => {
    assert.equal(c.buildBrief({ ...base, audience: 'Busy parents', tone: 'Playful', cta: 'Shop now', hookStyle: 'Question' }), 'Leather backpack, 20% off (goal: drive sales or sign-ups; for Busy parents; tone: playful; call to action: Shop now; hook style: question)');
  });
  test('hook style only applies to social posts', () => { assert.ok(!c.buildBrief({ ...base, type: 'carousel', hookStyle: 'Question' }).includes('hook style')); });
  test('whitespace is collapsed; empty promo gives nothing; unknown type gives nothing', () => {
    assert.equal(c.buildBrief({ ...base, promo: '  a   b\n c ' }), 'a b c (goal: drive sales or sign-ups)'); assert.equal(c.buildBrief({ ...base, promo: '   ' }), ''); assert.equal(c.buildBrief({ ...base, type: 'ad' }), '');
  });
  test('works without a goal', () => { assert.equal(c.buildBrief({ type: 'post', promo: 'Hello there' }), 'Hello there'); });
  test('never longer than the engine accepts: extras are dropped from the end first, then the text is cut', () => {
    const long = { ...base, promo: 'x'.repeat(150), audience: 'a'.repeat(30), tone: 'Bold', cta: 'Buy now' };
    const b = c.buildBrief(long); assert.ok(b.length <= 200, String(b.length)); assert.ok(b.includes('goal: drive sales or sign-ups')); assert.ok(!b.includes('call to action'));
    const huge = c.buildBrief({ ...base, promo: 'y'.repeat(500) }); assert.ok(huge.length <= 200); assert.ok(huge.endsWith('…') || huge.length <= 200);
    assert.ok(c.buildBrief({ ...base, type: 'carousel', promo: 'z'.repeat(500) }).length <= 300);
    for (const type of ['post', 'carousel', 'video']) for (const n of [1, 50, 199, 200, 201, 299, 300, 301, 1000]) assert.ok(c.buildBrief({ ...base, type, promo: 'k'.repeat(n), tone: 'Friendly', cta: 'Go', audience: 'Everyone' }).length <= c.TOPIC_LIMITS[type].max, `${type} ${n}`);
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
  const f = { type: 'post', goal: 'engagement', promo: 'New pack drops', pillarName: ' Education ', platforms: ['instagram'], productName: 'Pack', archetype: 'list', scriptType: 'tiktok', voiceover: true };
  test('social post starts with hooks: topic and pillarName only', () => {
    const r = c.requestFor(f); assert.equal(r.engine, 'hooks'); assert.deepEqual(Object.keys(r.args).sort(), ['pillarName', 'topic']); assert.equal(r.args.pillarName, 'Education');
  });
  test('then captions are written around the saved hook, for the chosen platforms', () => {
    const r = c.captionsRequest(f, 42); assert.deepEqual(Object.keys(r).sort(), ['hookId', 'pillarName', 'platforms', 'topic']); assert.equal(r.hookId, 42); assert.deepEqual(r.platforms, ['instagram']); assert.equal(c.captionsRequest(f, null).hookId, undefined);
  });
  test('carousel -> carousels: topic, pillarName, productName, archetype', () => {
    const r = c.requestFor({ ...f, type: 'carousel' }); assert.equal(r.engine, 'carousels'); assert.equal(r.args.productName, 'Pack'); assert.equal(r.args.archetype, 'list'); assert.ok(!('platforms' in r.args));
  });
  test('a carousel caption asks for one platform and has no hook; its brief is the post brief', () => {
    const r = c.carouselCaptionRequest({ ...f, type: 'carousel' }, [{ platform: 'facebook', status: 'connected' }, { platform: 'instagram', status: 'connected' }]); assert.deepEqual(r.platforms, ['facebook']); assert.ok(!('hookId' in r)); assert.ok(r.topic.includes('goal: spark engagement'));
  });
  test('video starts with a script: topic, pillarName, scriptType (default reels)', () => {
    const r = c.requestFor({ ...f, type: 'video' }); assert.equal(r.engine, 'scripts'); assert.deepEqual(r.args, { topic: r.args.topic, pillarName: 'Education', scriptType: 'tiktok' }); assert.equal(c.requestFor({ ...f, type: 'video', scriptType: '' }).args.scriptType, 'reels');
  });
  test('the video is then made from the saved script, booleans as strings', () => {
    assert.deepEqual(c.videoFields(f, 9), { scriptId: '9', includeVoiceover: 'true', includeCaptions: 'true' }); assert.equal(c.videoFields({ ...f, voiceover: false }, 9).includeVoiceover, 'false');
  });
  test('empty optional fields are left out; ad has no request', () => {
    const r = c.requestFor({ ...f, pillarName: '  ' }); assert.equal(r.args.pillarName, undefined); assert.equal(c.requestFor({ ...f, type: 'ad' }), null);
  });
  test('the brief carries the goal', () => { assert.ok(c.requestFor(f).args.topic.includes('goal: spark engagement')); });
  test('a video brief is limited to 200 characters, the scripts endpoint\'s limit', () => { assert.equal(c.TOPIC_LIMITS.video.max, 200); assert.ok(c.buildBrief({ type: 'video', goal: 'awareness', promo: 'v'.repeat(400) }).length <= 200); });
});

describe('results', () => {
  test('captionToSave keeps what the caption library needs', () => {
    assert.deepEqual(c.captionToSave({ platform: 'instagram', text: 'Hi', hashtags: ['#a'], extra: 1 }, { topic: 'T', pillarName: '' }), { platform: 'instagram', text: 'Hi', hashtags: ['#a'], topic: 'T', pillarName: undefined });
    assert.deepEqual(c.captionToSave({ platform: 'facebook', text: 'x' }, { topic: 'T' }).hashtags, []);
  });
  test('resultLink points at where each result lives', () => { assert.equal(c.resultLink('post').href, '/content/drafts'); assert.equal(c.resultLink('carousel').href, '/content/library?type=carousels'); assert.equal(c.resultLink('video').href, '/content/library?type=videos'); assert.equal(c.resultLink('ad'), null); });
});

describe('component contracts and scope', () => {
  test('the page uses the existing generator mutations and is scoped to the active organization', () => {
    const s = read('pages/content/create.js');
    for (const h of ['useGenerateHooksMutation', 'useBulkCreateHooksMutation', 'useGenerateCaptionsMutation', 'useGenerateScriptMutation', 'useCreateScriptMutation', 'useGenerateCarouselMutation', 'useGenerateVideoMutation', 'useGetPersonasQuery', 'useGetContentPillarsQuery']) assert.match(s, new RegExp(h));
    assert.match(s, /skip: !organizationId/); assert.match(s, /useAuthGuard/); assert.match(s, /useWorkspaceGuard/);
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
