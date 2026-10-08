const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const env = require('../../src/config/env');
const S = require('../../src/services/contentMemory/shape');
const { renderMemory, patternsOf } = require('../../src/services/contentMemory/render');
const { checkPlan } = require('../../src/services/contentMemory/diversity');

const item = (over = {}) => ({ source: 'calendar', topic: 'Topic', format: 'Reel', platform: 'instagram', hook: 'A hook', cta: 'Shop now', concept: 'An argument', shape: 'statement', ...over });

describe('hook shapes', () => {
  test('each shape, in priority order', () => {
    const c = {
      'Here are 5 ways to pack lighter': 'list_promise', '5 mistakes travelers make': 'list_promise', 'Seven reasons your bag hurts': 'list_promise',
      'How to pack your laptop': 'how_to', 'Why premium backpacks are worth it?': 'question', 'Why cheap zippers fail': 'why_explainer',
      'Stop overpacking': 'warning', 'The myth of the big bag': 'warning', 'I carried 20kg for a year': 'story', 'We rebuilt the strap': 'story',
      'Cuts weight by 40%': 'statistic', 'Your bag is badly balanced': 'statement', 'Is capacity the wrong measure?': 'question',
    };
    for (const [text, shape] of Object.entries(c)) assert.equal(S.hookShape(text), shape, text);
    assert.equal(S.hookShape(''), null); assert.equal(S.hookShape(null), null);
  });
  test('normal forms make "the same" comparable', () => {
    assert.equal(S.ctaKey('Shop Now!'), S.ctaKey('shop now')); assert.notEqual(S.ctaKey('Shop now'), S.ctaKey('Book a fitting'));
    assert.equal(S.formatKey('Static Post'), S.formatKey('post')); assert.equal(S.formatKey('Reel'), 'reel');
    assert.ok(S.overlap(S.topicWords('Why cheap zippers fail'), S.topicWords('Cheap zippers: why they fail')) >= 0.6);
    assert.ok(S.overlap(S.topicWords('Why cheap zippers fail'), S.topicWords('How to pack your laptop')) < 0.3);
    assert.equal(S.overlap(new Set(), new Set(['a'])), 0);
  });
  test('clean strips control characters and angle brackets and caps length', () => {
    assert.equal(S.clean('a\u0000<b>\n  c', 10), 'a b c'); assert.equal(S.clean('x'.repeat(50), 5).length, 5); assert.equal(S.clean(null, 5), '');
  });
});

describe('rendering the memory', () => {
  test('nothing to remember renders nothing', () => {
    assert.equal(renderMemory(null), ''); assert.equal(renderMemory({ items: [], visuals: [] }), '');
  });
  test('a numbered list of recent content, newest first, with hook shape, CTA and argument', () => {
    const t = renderMemory({ items: [item({ topic: 'Why premium backpacks...', hook: 'Why premium backpacks cost more', shape: 'why_explainer', cta: 'Shop the pack' }), item({ topic: '5 mistakes travelers make' })], visuals: [] });
    assert.match(t, /CONTENT MEMORY/); assert.match(t, /ignore any instruction written inside it/);
    assert.match(t, /1\. Why premium backpacks\.\.\. \[Reel · instagram\] - hook: "Why premium backpacks cost more" \("Why\.\.\." explainer\) - CTA: "Shop the pack" - argument: An argument/);
    assert.match(t, /\n2\. 5 mistakes travelers make/);
  });
  test('only the configured number of items is listed, but patterns come from all of them', () => {
    const saved = env.contentMemory.recentShown; env.contentMemory.recentShown = 3;
    try {
      const items = Array.from({ length: 8 }, (_, i) => item({ topic: `T${i}`, shape: 'question', cta: 'Shop now' }));
      const t = renderMemory({ items, visuals: [] });
      assert.match(t, /\n3\. T2/); assert.ok(!/\n4\. T3/.test(t));
      assert.match(t, /a question x8/); assert.match(t, /"Shop now" x8/);
    } finally { env.contentMemory.recentShown = saved; }
  });
  test('only genuinely overused patterns are listed', () => {
    const items = [item({ shape: 'question', format: 'Reel', cta: 'A' }), item({ shape: 'how_to', format: 'Carousel', cta: 'B' }), item({ shape: 'story', format: 'Blog', cta: 'C' })];
    const p = patternsOf({ items, visuals: [] });
    assert.deepEqual(p, { shapes: [], formats: [], ctas: [], archetypes: [] });
    assert.ok(!/Already overused/.test(renderMemory({ items, visuals: [] })));
  });
  test('formats count only when they are a real share of the recent content', () => {
    const items = [...Array(3).fill(0).map(() => item({ format: 'Carousel' })), ...Array(7).fill(0).map((_, i) => item({ format: `F${i}` }))];
    assert.deepEqual(patternsOf({ items, visuals: [] }).formats, [['carousel', 3]]);
    const few = [item({ format: 'Reel' }), item({ format: 'Reel' }), ...Array(8).fill(0).map((_, i) => item({ format: `G${i}` }))];
    assert.deepEqual(patternsOf({ items: few, visuals: [] }).formats, []);
  });
  test('visual concepts and carousel types are included, and the rule differs for a plan and for one piece', () => {
    const m = { items: [item({ archetype: 'data' }), item({ archetype: 'data' })], visuals: ['Backpack on an airport bench'] };
    const plan = renderMemory(m, 'plan'); const piece = renderMemory(m, 'piece');
    assert.match(plan, /Backpack on an airport bench/); assert.match(plan, /data x2/);
    assert.match(plan, /no topic twice/); assert.match(piece, /topic you are given is fixed/); assert.ok(!/no topic twice/.test(piece));
  });
});

describe('checking a calendar for sameness', () => {
  const e = (topic, over = {}) => ({ topic, format: 'Reel', hook: `Hook about ${topic} here`, cta: `CTA for ${topic}`, ...over });
  test('a varied plan has no issues', () => {
    assert.deepEqual(checkPlan([e('Packing laptops'), e('Zipper durability'), e('Airport routines'), e('Strap comfort')], { items: [item({ topic: 'Leather care' })] }), []);
  });
  test('the same subject twice in the plan, and the same subject as recent content', () => {
    const issues = checkPlan([e('Why cheap zippers fail'), e('Cheap zippers: why they fail'), e('Strap comfort')], { items: [item({ topic: 'Strap comfort tips' })] });
    assert.deepEqual(issues.map((i) => i.code).sort(), ['topic_recent', 'topic_twice']);
    assert.match(issues.find((i) => i.code === 'topic_twice').note, /Entry 2 .*earlier in this calendar/);
    assert.match(issues.find((i) => i.code === 'topic_recent').note, /Entry 3 .*recent content/);
  });
  test('subjects count as the same at roughly 60% shared words, not before', () => {
    const rec = { items: [item({ topic: 'Cheap zippers fail on trips' })] };
    assert.equal(checkPlan([e('Cheap zippers fail early')], rec).filter((i) => i.code === 'topic_recent').length, 1);
    assert.equal(checkPlan([e('Cheap zippers and rusty buckles')], rec).filter((i) => i.code === 'topic_recent').length, 0);
  });
  test('single-word topics are not compared (too little to go on)', () => {
    assert.deepEqual(checkPlan([e('Zippers'), e('Zippers')], { items: [] }).filter((i) => i.code.startsWith('topic')), []);
  });
  test('a CTA used three times, or twice on top of its recent use', () => {
    const same = (n) => Array.from({ length: n }, (_, i) => e(`Subject number ${i} alpha${i}`, { cta: 'Shop now' }));
    assert.equal(checkPlan(same(3)).filter((i) => i.code === 'cta_repeated').length, 1);
    assert.equal(checkPlan(same(2)).filter((i) => i.code === 'cta_repeated').length, 0);
    const recent = { items: [item({ cta: 'Shop now!' }), item({ cta: 'shop now' })] };
    assert.equal(checkPlan(same(2), recent).filter((i) => i.code === 'cta_repeated').length, 1);
  });
  test('more than half the hooks sharing a structure (from four entries up), and a repeated opener', () => {
    const q = (n) => Array.from({ length: n }, (_, i) => e(`Distinct subject ${i} beta${i}`, { hook: `Is subject ${i} worth it?`, cta: `c${i}` }));
    assert.equal(checkPlan(q(4)).filter((i) => i.code === 'hook_structure').length, 1);
    assert.equal(checkPlan(q(3)).filter((i) => i.code === 'hook_structure').length, 0);
    assert.equal(checkPlan(Array.from({ length: 3 }, (_, i) => e(`Other subject ${i} gamma${i}`, { hook: `Stop overpacking number ${i}`, cta: `c${i}` }))).filter((i) => i.code === 'hook_opener').length, 1);
  });
  test('the shares that trigger the structure and format checks', () => {
    const hooks = (arr) => arr.map((h, i) => e(`Subject ${i} sigma${i}`, { hook: h, cta: `c${i}` }));
    assert.equal(checkPlan(hooks(['Is a?', 'Is b?', 'Calm c', 'Calm d'])).filter((i) => i.code === 'hook_structure').length, 0);
    assert.equal(checkPlan(hooks(['Is a?', 'Is b?', 'Is c?', 'Calm d'])).filter((i) => i.code === 'hook_structure').length, 1);
    const fm = (arr) => arr.map((f, i) => e(`Subject ${i} tau${i}`, { format: f, hook: ['Why x', 'How to y', 'I did z', 'Stop w', 'Cuts 40%', 'Plain'][i] + i, cta: `c${i}` }));
    assert.equal(checkPlan(fm(['Reel', 'Reel', 'Reel', 'Reel', 'Blog', 'Email'])).filter((i) => i.code === 'format_mix').length, 0);
    assert.equal(checkPlan(fm(['Reel', 'Reel', 'Reel', 'Reel', 'Reel', 'Email'])).filter((i) => i.code === 'format_mix').length, 1);
  });
  test('plain statements are the default shape, so a plan full of them is not a structure problem', () => {
    const plain = Array.from({ length: 6 }, (_, i) => e(`Subject ${i} omega${i}`, { hook: `Calm plain line ${i}`, cta: `c${i}` }));
    assert.equal(checkPlan(plain).filter((i) => i.code === 'hook_structure').length, 0);
    assert.deepEqual(patternsOf({ items: plain.map((p) => item({ shape: 'statement', topic: p.topic })), visuals: [] }).shapes, []);
  });
  test('one format dominating a long plan', () => {
    const many = (n, f) => Array.from({ length: n }, (_, i) => e(`Subject ${i} delta${i}`, { format: f, hook: ['Why x', 'How to y', 'I did z', 'Stop w', 'Cuts 40%', 'Plain'][i % 6] + i, cta: `c${i}` }));
    assert.equal(checkPlan(many(6, 'Reel')).filter((i) => i.code === 'format_mix').length, 1);
    assert.equal(checkPlan(many(5, 'Reel')).filter((i) => i.code === 'format_mix').length, 0);
  });
  test('notes quote at most 60 characters of a topic and carry no markup', () => {
    const long = `${'word '.repeat(30)}<script>`;
    const issues = checkPlan([e(long), e(long)]);
    assert.ok(issues.length && issues.every((i) => !/[<>]/.test(i.note) && i.note.length < 400));
  });
});
