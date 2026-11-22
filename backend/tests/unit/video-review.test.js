const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { reviewVideo, secondsOf, linesFor } = require('../../src/services/qualityJudge/videoReview');

const good = () => ({ hook: 'Stop scrolling now', scenes: [{ visual: 'Bag on a desk', voiceover: 'Meet the Roam Backpack today', duration: '0-4s' }, { visual: 'Close-up of stitching', voiceover: 'Built to last for years', duration: '4-8s' }, { visual: 'Packed for a trip', voiceover: 'Everything fits and stays dry', duration: '8-13s' }], cta: 'Shop now' });
const shotsOf = (s) => [{ visual: s.hook, voiceover: s.hook }, ...s.scenes.map((x) => ({ visual: x.visual, voiceover: x.voiceover })), { visual: s.cta, voiceover: s.cta }];
const facts = { product: { name: 'Roam Backpack', price: 1999, description: 'Waterproof laptop backpack.' }, ownWords: 'launch' };

describe('video review: structure from the script', () => {
  test('a tight script with its product named passes', () => {
    const s = good(); const r = reviewVideo(s, shotsOf(s), { productName: 'Roam Backpack', facts });
    assert.equal(r.status, 'passed'); assert.ok(r.overall >= 8); assert.equal(r.reviewKind, 'automatic'); assert.deepEqual(r.reasons, []);
  });
  test('a long hook does not land in the first seconds', () => {
    const s = good(); s.hook = 'Have you ever wondered why most backpacks fall apart after one season of regular travel'; const r = reviewVideo(s, shotsOf(s), {});
    assert.equal(r.status, 'needs_review'); assert.ok(r.metrics.hook_timing.score <= 6); assert.match(r.reasons.join(' '), /Hook in the first seconds/);
  });
  test('a first frame that only says "Opening hook" is caught', () => {
    const s = good(); const shots = shotsOf(s); shots[0].visual = 'Opening hook'; const r = reviewVideo(s, shots, {});
    assert.ok(r.metrics.hook_timing.score <= 4); assert.match(r.metrics.hook_timing.fix, /label/);
  });
  test('no hook, too few scenes, and an empty scene are each reported', () => {
    assert.ok(reviewVideo({ scenes: [] , cta: 'x' }, [], {}).metrics.hook_timing.score <= 2);
    const one = { hook: 'Hi there', scenes: [{ visual: 'a', voiceover: 'b', duration: '0-3s' }], cta: 'Go' }; assert.ok(reviewVideo(one, shotsOf(one), {}).metrics.scene_coverage.score <= 5);
    const gap = good(); gap.scenes[1] = { visual: '', voiceover: '', duration: '4-8s' }; assert.ok(reviewVideo(gap, shotsOf(gap), {}).metrics.scene_coverage.score < 8);
  });
  test('a script with nothing in it fails', () => { assert.equal(reviewVideo({}, [], {}).status, 'failed'); });
  test('too many words for the time, and a video that is far too long', () => {
    const s = good(); s.scenes[0].voiceover = Array(30).fill('word').join(' '); s.scenes[0].duration = '0-3s';
    assert.ok(reviewVideo(s, shotsOf(s), {}).metrics.pacing.score < 8);
    const long = good(); assert.ok(reviewVideo(long, shotsOf(long), { measured: { durationSec: 95, hasAudio: true, shotSeconds: [3] }, voiceover: true }).metrics.pacing.score <= 5);
  });
  test('captions that would cover the picture, and cards with too much text for a phone', () => {
    const s = good(); s.scenes[0].voiceover = Array(40).fill('lengthy').join(' '); assert.ok(reviewVideo(s, shotsOf(s), {}).metrics.caption_alignment.score < 8);
    assert.equal(reviewVideo(s, shotsOf(s), { captions: false }).metrics.caption_alignment.applicable, false);
    const t = good(); const shots = shotsOf(t); shots[1].visual = Array(40).fill('wordy').join(' '); assert.ok(reviewVideo(t, shots, {}).metrics.mobile_readability.score < 8);
  });
  test('a chosen product that is never named', () => {
    const s = good(); const r = reviewVideo(s, shotsOf(s), { productName: 'Zephyr Duffel' }); assert.equal(r.metrics.product_identity.score, 5);
    assert.equal(reviewVideo(s, shotsOf(s), {}).metrics.product_identity.applicable, false);
  });
  test('an unsupported promise fails the review', () => {
    const s = good(); s.scenes[0].voiceover = 'Free shipping on every order, guaranteed'; const r = reviewVideo(s, shotsOf(s), { facts });
    assert.equal(r.status, 'failed'); assert.ok(r.claims.blocked.length >= 1); assert.match(r.reasons[0], /not in the product facts/);
    s.scenes[0].voiceover = 'Free shipping on every order'; assert.equal(reviewVideo(s, shotsOf(s), { facts: { ...facts, ownWords: 'free shipping on every order' } }).status, 'passed');
  });
});

describe('video review: what was measured in the finished file', () => {
  test('a voiceover that was asked for but is missing fails', () => {
    const s = good(); const r = reviewVideo(s, shotsOf(s), { voiceover: true, measured: { durationSec: 14, hasAudio: false, shotSeconds: [3, 4, 4, 3] } });
    assert.equal(r.status, 'failed'); assert.equal(r.metrics.audio_duration.score, 0);
  });
  test('a sound video with its voiceover passes and the measured numbers are kept', () => {
    const s = good(); const r = reviewVideo(s, shotsOf(s), { voiceover: true, measured: { durationSec: 16, hasAudio: true, shotSeconds: [2.5, 4, 4, 3] } });
    assert.equal(r.status, 'passed'); assert.equal(r.measured.durationSec, 16);
  });
  test('a first shot that drags past five seconds', () => {
    const s = good(); const r = reviewVideo(s, shotsOf(s), { voiceover: true, measured: { durationSec: 20, hasAudio: true, shotSeconds: [7, 4, 4, 3] } });
    assert.ok(r.metrics.hook_timing.score <= 5);
  });
  test('the review says what it did not check', () => { const s = good(); const r = reviewVideo(s, shotsOf(s), {}); assert.equal(r.notChecked.length, 2); assert.match(r.notChecked[0], /slideshow-style/); });
});

describe('helpers', () => {
  test('durations are read from ranges, single values and words', () => { assert.equal(secondsOf('0-3s'), 3); assert.equal(secondsOf('5 - 8 seconds'), 3); assert.equal(secondsOf('4s'), 4); assert.equal(secondsOf('soon'), null); });
  test('line counting wraps on whole words', () => { assert.equal(linesFor('aaaa bbbb', 10), 1); assert.equal(linesFor('aaaa bbbb', 6), 2); assert.equal(linesFor('', 10), 0); });
});
