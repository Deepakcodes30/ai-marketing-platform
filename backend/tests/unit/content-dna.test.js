require('../helpers/env');
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const sharp = require('sharp');
const T = require('../../src/services/contentDna/tags');
const { familyOf, colorFamilyOfBuffer } = require('../../src/services/contentDna/image');
const { rateOf, isFinal, WINDOW } = require('../../src/services/contentDna/insights');
const { analyse, THRESHOLDS } = require('../../src/services/contentDna/analyze');
const { summarise, isExploreSlot } = require('../../src/services/contentDna/guidance');
const { verdictFor } = require('../../src/services/contentDna/assess');
const env = require('../../src/config/env');
const ledger = require('../../src/services/learningLedger.service');

describe('tags: hook style', () => {
  const cases = [
    ['5 mistakes travelers make', 'list'], ['How to pack a laptop bag', 'how_to'], ['Tired of straps digging in?', 'problem_led'], ['Why cheap zippers fail', 'problem_led'],
    ['The truth about waterproof bags', 'myth_busting'], ['Rated 4.9 by 2,000 customers', 'social_proof'], ['I carried this bag for a year', 'story'], ['What if your bag charged your phone?', 'curiosity'],
    ['Meet the lighter pack', 'benefit_led'], ['The Monday collection', 'statement'],
  ];
  for (const [text, want] of cases) test(`"${text}" is ${want}`, () => assert.equal(T.hookAngle(text), want));
  test('nothing in, nothing out', () => { assert.equal(T.hookAngle(''), null); assert.equal(T.hookAngle(null), null); });
});

describe('tags: other qualities', () => {
  test('call to action', () => {
    assert.equal(T.ctaCategory('Save this for your next trip'), 'save_share'); assert.equal(T.ctaCategory('Comment your favourite'), 'comment'); assert.equal(T.ctaCategory('Subscribe to our newsletter'), 'signup');
    assert.equal(T.ctaCategory('Shop the pack'), 'shop'); assert.equal(T.ctaCategory('Learn more'), 'learn'); assert.equal(T.ctaCategory('Link in bio'), 'visit'); assert.equal(T.ctaCategory('Be well'), 'other'); assert.equal(T.ctaCategory(''), null);
  });
  test('offer', () => {
    assert.equal(T.offerType('20% off this week'), 'discount'); assert.equal(T.offerType('Free shipping on all orders'), 'free_shipping'); assert.equal(T.offerType('Today only, hurry'), 'limited_time');
    assert.equal(T.offerType('A bundle for two'), 'bundle'); assert.equal(T.offerType('A free gift with every order'), 'free_gift'); assert.equal(T.offerType('Our new bag is here'), 'none'); assert.equal(T.offerType(''), null);
  });
  test('caption length ignores hashtags and has exact boundaries', () => {
    assert.equal(T.captionLength('a'.repeat(90)), 'short'); assert.equal(T.captionLength('a'.repeat(91)), 'medium'); assert.equal(T.captionLength('a'.repeat(280)), 'medium'); assert.equal(T.captionLength('a'.repeat(281)), 'long');
    assert.equal(T.captionLength(`Short one #${'x'.repeat(300)}`), 'short'); assert.equal(T.captionLength(''), null);
  });
  test('visual framing', () => {
    assert.equal(T.visualFraming('A close-up of the zipper'), 'close_up'); assert.equal(T.visualFraming('Flat lay of travel items'), 'flat_lay'); assert.equal(T.visualFraming('A woman carrying the bag'), 'person_in_use');
    assert.equal(T.visualFraming('On a street in the rain'), 'lifestyle_scene'); assert.equal(T.visualFraming('Product on a white background'), 'studio_clean'); assert.equal(T.visualFraming('Something abstract'), null);
  });
  test('carousel length bands have exact edges', () => {
    assert.equal(T.slideBand(1), null); assert.equal(T.slideBand(2), '2-4'); assert.equal(T.slideBand(4), '2-4'); assert.equal(T.slideBand(5), '5-7'); assert.equal(T.slideBand(7), '5-7'); assert.equal(T.slideBand(8), '8+'); assert.equal(T.slideBand(null), null);
  });
  test('funnel stage', () => {
    assert.equal(T.funnelStage('drive sales'), 'conversion'); assert.equal(T.funnelStage('drive traffic'), 'consideration'); assert.equal(T.funnelStage('build trust'), 'awareness'); assert.equal(T.funnelStage('xyz'), null);
  });
  test('format', () => {
    assert.equal(T.formatKind({ format: 'Carousel' }), 'carousel'); assert.equal(T.formatKind({ mediaType: 'image', mediaCount: 4 }), 'carousel'); assert.equal(T.formatKind({ format: 'Reel' }), 'video');
    assert.equal(T.formatKind({ mediaType: 'image', mediaCount: 1 }), 'image'); assert.equal(T.formatKind({ mediaCount: 0 }), 'text');
  });
  test('tagPost keeps only what it could read and reads the lineage', () => {
    const tags = T.tagPost({
      post: { caption: 'Tired of heavy bags? 20% off today only', mediaType: 'image', mediaUrls: ['a', 'b', 'c', 'd', 'e', 'f'] },
      lineage: { entry: { hook: 'Tired of heavy bags?', cta: 'Shop now', objective: 'drive sales', format: 'Carousel', pillarName: 'Education' }, carousel: { archetype: 'educational', slides: [1, 2, 3, 4, 5], cta: 'x' }, brief: { visualDirection: { scene: 'close-up of the strap' }, concept: '' }, opportunity: { audience: 'Business Travelers' } },
      colorFamily: 'warm_tones',
    });
    assert.deepEqual(tags, { hookAngle: 'problem_led', ctaCategory: 'shop', offerType: 'discount', captionLength: 'short', visualFraming: 'close_up', slideBand: '5-7', funnelStage: 'conversion', layout: 'educational', format: 'carousel', colorFamily: 'warm_tones', audience: 'business travelers', pillar: 'education' });
    assert.deepEqual(T.tagPost({ post: { caption: null, mediaUrls: null } }), { format: 'text' }, 'a bare post gets only what is true of it');
  });
  test('every dimension reads as a sentence', () => {
    assert.equal(T.DIMENSIONS.hookAngle.phrase('problem_led'), 'problem-led hooks'); assert.equal(T.DIMENSIONS.slideBand.phrase('5-7'), '5-7-slide carousels'); assert.equal(T.DIMENSIONS.visualFraming.phrase('close_up'), 'close-up imagery');
    assert.equal(T.DIMENSIONS.offerType.phrase('none'), 'posts with no offer');
  });
});

describe('image colour family', () => {
  const px = (r, g, b, n = 20) => Array.from({ length: n }, () => [r, g, b]);
  test('families', () => {
    assert.equal(familyOf(px(230, 90, 30)), 'warm_tones'); assert.equal(familyOf(px(40, 160, 70)), 'green_tones'); assert.equal(familyOf(px(40, 90, 220)), 'blue_tones');
    assert.equal(familyOf(px(200, 50, 200)), 'pink_purple_tones'); assert.equal(familyOf(px(10, 10, 12)), 'dark'); assert.equal(familyOf(px(245, 245, 245)), 'light_neutral'); assert.equal(familyOf(px(128, 126, 127)), 'muted_neutral'); assert.equal(familyOf([]), null);
  });
  test('reads a real picture; a broken one gives nothing', async () => {
    const png = await sharp({ create: { width: 40, height: 40, channels: 3, background: '#2A5BD7' } }).png().toBuffer();
    assert.equal(await colorFamilyOfBuffer(png), 'blue_tones'); assert.equal(await colorFamilyOfBuffer(Buffer.from('not an image')), null);
  });
});

describe('measuring: rates', () => {
  test('rate of reach is preferred; followers are the fallback; unknown stays unknown', () => {
    assert.deepEqual(rateOf({ likes: 8, comments: 1, shares: 1, saves: 0, reach: 100 }, 5000), { engagements: 10, engagementRate: 0.1, basis: 'reach' });
    assert.deepEqual(rateOf({ likes: 8, comments: 1, shares: null, saves: null, reach: null }, 300), { engagements: 9, engagementRate: 0.03, basis: 'followers' });
    assert.deepEqual(rateOf({ likes: 8, comments: 1, shares: 0, saves: 0, reach: 0 }, null), { engagements: 9, engagementRate: null, basis: null });
    assert.deepEqual(rateOf({ likes: null, comments: null, shares: 4, saves: 2, reach: 50 }, 100), { engagements: null, engagementRate: null, basis: null });
    assert.equal(rateOf({ likes: 500, comments: 0, shares: 0, saves: 0, reach: 100 }, null).engagementRate, 1, 'capped at 100%');
  });
  test('a post is final once it was read 7+ days after publishing', () => {
    const pub = new Date('2026-09-01T00:00:00Z'); const at = (d) => new Date(pub.getTime() + d * 864e5);
    assert.equal(isFinal({ metricsSyncedAt: at(6.9), engagementRate: 0.1 }, pub), false); assert.equal(isFinal({ metricsSyncedAt: at(7), engagementRate: 0.1 }, pub), true);
    assert.equal(isFinal({ metricsSyncedAt: at(8), engagementRate: null }, pub), false, 'a post with no usable rate is read again'); assert.equal(isFinal(null, pub), false); assert.equal(WINDOW.FINAL_AFTER_DAYS, 7);
  });
});

describe('learning: analysis', () => {
  const rows = (spec) => spec.flatMap(([platform, attrs, rates, basis = 'reach']) => rates.map((r) => ({ platform, engagementRate: r, basis, attributes: attrs })));
  const IG = (attrs, rates, basis) => ['instagram', attrs, rates, basis];
  test('too few posts: nothing is claimed', () => {
    const a = analyse(rows([IG({ hookAngle: 'list' }, [0.1, 0.1, 0.1]), IG({ hookAngle: 'story' }, [0.02, 0.02, 0.02])]));
    assert.equal(a.sufficientData, false); assert.deepEqual(a.observations, []); assert.match(a.reason, /at least 8/);
  });
  test('a clear winner and a clear loser, each with at least 3 posts', () => {
    const a = analyse(rows([IG({ hookAngle: 'problem_led' }, [0.09, 0.1, 0.11]), IG({ hookAngle: 'statement' }, [0.02, 0.03, 0.025]), IG({ hookAngle: 'story' }, [0.06, 0.06, 0.06])]));
    assert.equal(a.sufficientData, true);
    const by = Object.fromEntries(a.observations.map((o) => [o.value, o]));
    assert.equal(by.problem_led.kind, 'WORKED'); assert.equal(by.statement.kind, 'FAILED'); assert.equal(by.story, undefined, 'a typical group is no finding');
    assert.equal(by.problem_led.platform, 'organic'); assert.equal(by.problem_led.source, 'organic_dna'); assert.equal(by.problem_led.evidence.n, 3); assert.equal(by.problem_led.evidence.strength, 'normal');
    assert.match(by.problem_led.claim, /^Problem-led hooks earned \d+% more engagement than your other posts on the same platform \(3 posts, measured on reach\)\.$/);
    assert.match(by.statement.claim, /less engagement/);
  });
  test('a group needs 3 posts, and strength needs 5', () => {
    const two = analyse(rows([IG({ hookAngle: 'problem_led' }, [0.2, 0.2]), IG({ hookAngle: 'statement' }, [0.03, 0.03, 0.03, 0.03, 0.03, 0.03])]));
    assert.deepEqual(two.observations, []); assert.equal(two.dimensions.hookAngle.find((g) => g.value === 'problem_led').verdict, 'too_few');
    const five = analyse(rows([IG({ hookAngle: 'problem_led' }, [0.2, 0.2, 0.2, 0.2, 0.2]), IG({ hookAngle: 'statement' }, [0.03, 0.03, 0.03])]));
    assert.equal(five.observations.find((o) => o.value === 'problem_led').evidence.strength, 'strong'); assert.equal(THRESHOLDS.MIN_GROUP, 3);
  });
  test('one viral post does not make a pattern: the median must agree', () => {
    const a = analyse(rows([IG({ hookAngle: 'list' }, [0.01, 0.01, 0.9]), IG({ hookAngle: 'statement' }, [0.05, 0.05, 0.05, 0.05, 0.05])]));
    assert.equal(a.observations.find((o) => o.value === 'list'), undefined);
  });
  test('the 20% bar: just under is typical, at it is a finding', () => {
    // group mean index vs the rest of the posts
    const mk = (g) => analyse(rows([IG({ hookAngle: 'a' }, [g, g, g]), IG({ hookAngle: 'b' }, [0.05, 0.05, 0.05, 0.05, 0.05])]));
    const under = mk(0.055); const over = mk(0.08);
    assert.equal(under.observations.some((o) => o.value === 'a'), false); assert.equal(over.observations.some((o) => o.value === 'a' && o.kind === 'WORKED'), true);
  });
  test('platforms are compared with their own average: a platform that simply gets more engagement is not a pattern', () => {
    // every instagram post is 10x any facebook post, but within each platform "reel" is no better than "image"
    const a = analyse(rows([
      ['instagram', { format: 'video' }, [0.1, 0.1, 0.1]], ['instagram', { format: 'image' }, [0.1, 0.1, 0.1]],
      ['facebook', { format: 'video' }, [0.01, 0.01, 0.01]], ['facebook', { format: 'image' }, [0.01, 0.01, 0.01]],
    ]));
    assert.equal(a.sufficientData, true); assert.deepEqual(a.observations, []);
  });
  test('a platform with fewer than 3 measured posts is left out', () => {
    const a = analyse(rows([IG({ format: 'video' }, [0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1]), ['facebook', { format: 'image' }, [0.5, 0.5]]]));
    assert.equal(a.postsCompared, 8); assert.deepEqual(a.platforms, ['instagram']);
  });
  test('rates on different bases are never mixed: the more common basis is used, the rest counted', () => {
    const a = analyse(rows([IG({ hookAngle: 'list' }, [0.1, 0.1, 0.1, 0.1], 'reach'), IG({ hookAngle: 'story' }, [0.05, 0.05, 0.05, 0.05], 'reach'), IG({ hookAngle: 'list' }, [0.9, 0.9], 'followers')]));
    assert.equal(a.basis, 'reach'); assert.equal(a.leftOutOtherBasis, 2); assert.equal(a.postsCompared, 8);
    assert.equal(analyse(rows([IG({}, [0.1, 0.1, 0.1], 'reach'), IG({}, [0.1, 0.1, 0.1, 0.1], 'followers')])).basis, 'followers');
  });
  test('posts with no rate are ignored; a dimension nobody tagged does not appear', () => {
    const a = analyse([...rows([IG({ hookAngle: 'list' }, [0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1])]), { platform: 'instagram', engagementRate: null, basis: null, attributes: { hookAngle: 'story' } }]);
    assert.equal(a.postsMeasured, 8); assert.deepEqual(Object.keys(a.dimensions), ['hookAngle']);
  });
  test('observations fold into the ledger exactly like any other source', () => {
    const a = analyse(rows([IG({ hookAngle: 'problem_led' }, [0.09, 0.1, 0.11, 0.1, 0.1]), IG({ hookAngle: 'statement' }, [0.02, 0.03, 0.025])]));
    const merged = ledger.mergeObservation(null, a.observations.find((o) => o.value === 'problem_led'), { now: new Date('2026-10-01') });
    assert.equal(merged.status, 'supported', 'a strong single sighting is supported, not confirmed'); assert.equal(merged.platform, 'organic');
  });
});

describe('guidance', () => {
  const rowsById = new Map([[1, { dimension: 'hookAngle', value: 'problem_led' }], [2, { dimension: 'visualFraming', value: 'close_up' }], [3, { dimension: 'slideBand', value: '5-7' }], [4, { dimension: 'layout', value: 'educational' }], [5, { dimension: 'hookAngle', value: 'list' }], [6, { dimension: 'offerType', value: 'discount' }]]);
  test('the strongest per quality, in the "tends to use" sentence the brief asked for', () => {
    const s = summarise([{ learningId: 1, mode: 'steer' }, { learningId: 5, mode: 'steer' }, { learningId: 2, mode: 'steer' }, { learningId: 4, mode: 'steer' }, { learningId: 3, mode: 'steer' }, { learningId: 6, mode: 'avoid' }], rowsById);
    assert.equal(s.steer.hookAngle, 'problem_led'); assert.deepEqual(s.avoid, [{ dimension: 'offerType', value: 'discount' }]);
    assert.equal(s.sentence, "This brand's best-performing content tends to use problem-led hooks, close-up imagery, educational carousels and 5-7-slide carousels.");
  });
  test('nothing to steer with: no sentence; an unknown quality is ignored', () => {
    assert.equal(summarise([], rowsById).sentence, null); assert.equal(summarise([{ learningId: 99, mode: 'steer' }], rowsById).sentence, null);
    assert.equal(summarise([{ learningId: 1, mode: 'steer' }], rowsById).sentence, "This brand's best-performing content tends to use problem-led hooks.");
  });
  test('every Nth piece is an exploration slot', () => {
    const was = env.contentDna.exploreEvery; env.contentDna.exploreEvery = 4;
    try { assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 7].map(isExploreSlot), [false, false, false, true, false, false, false, true]); assert.equal(isExploreSlot(-1), false); assert.equal(isExploreSlot(undefined), false); } finally { env.contentDna.exploreEvery = was; }
  });
});

describe('scoring', () => {
  test('wide bars for a single noisy post', () => {
    assert.equal(verdictFor(1.5), 'BETTER'); assert.equal(verdictFor(1.49), 'SIMILAR'); assert.equal(verdictFor(1), 'SIMILAR'); assert.equal(verdictFor(1 / 1.5), 'WORSE'); assert.equal(verdictFor(0.68), 'SIMILAR');
  });
});

describe('ledger header', () => {
  test('a custom header replaces the campaign wording', () => {
    const l = [{ id: 1, platform: 'organic', source: 'organic_dna', dimension: 'hookAngle', value: 'list', kind: 'WORKED', status: 'supported', claim: 'Lists earned more.', evidence: { strength: 'strong' }, observations: 1 }];
    assert.match(ledger.buildLearningContext(l, 'organic', { header: 'MY HEADER' }).text, /^MY HEADER/); assert.match(ledger.buildLearningContext(l, 'organic').text, /past campaigns/);
  });
});
