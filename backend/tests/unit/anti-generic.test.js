const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { detect, scoreOf, isGeneric } = require('../../src/services/antiGeneric/detect');
const { findRepetition } = require('../../src/services/antiGeneric/repetition');
const { assess, MESSAGE } = require('../../src/services/antiGeneric');
const R = require('../../src/services/qualityJudge/rubrics');
const S = require('../../src/services/qualityJudge/score');
const { judgeContent, applyGeneric } = require('../../src/services/qualityJudge/contentJudge');

const codes = (subject, opts) => detect(subject, opts).map((f) => f.code).sort();
const hookOf = (hook) => ({ hook, captions: [] });
const capOf = (text) => ({ hook: '', captions: [{ platform: 'instagram', text }] });

describe('stock openers and list promises', () => {
  test('listicle openers are caught in their usual shapes', () => {
    for (const h of ['Here are 5 ways to pack lighter', "Here's 7 tips for better sleep", 'Here are five simple ways to travel', 'These are the top 10 reasons to switch', 'Discover 3 secrets of great packing']) {
      assert.ok(codes(hookOf(h)).includes('listicle_opener'), h);
    }
    assert.ok(codes(hookOf('7 ways to pack a carry-on')).includes('listicle_title'));
  });
  test('"Did you know" and its cousins', () => {
    for (const h of ['Did you know your bag is too heavy?', 'Have you ever wondered why zips fail?', 'Are you tired of sore shoulders?', 'Imagine a world where you never overpack']) {
      assert.ok(codes(hookOf(h)).includes('did_you_know'), h);
    }
  });
  test('"In today\'s fast-paced world" and its cousins, with straight or curly apostrophes', () => {
    for (const h of ["In today's fast-paced world, travel matters", 'In today’s digital age we all travel', 'Now more than ever, bags matter', 'In the ever-changing landscape of travel']) {
      assert.ok(codes(hookOf(h)).includes('fast_paced_intro'), h);
    }
  });
  test('opener rules only look at the start: the same words deep in a caption are fine', () => {
    const late = `${'We stitched the strap by hand in a small workshop near the harbour. '.repeat(3)}Did you know? Here are 5 ways it helps.`;
    assert.deepEqual(codes(capOf(late)), []);
  });
});

describe('generic language elsewhere', () => {
  test('motivational filler, vague benefits and AI voice', () => {
    assert.ok(codes(capOf('Unlock your full potential and take it to the next level.')).includes('motivational'));
    assert.ok(codes(capOf('Premium quality for every occasion, the perfect one-stop shop.')).includes('vague_benefit'));
    assert.ok(codes(capOf("Let's delve into the ever-evolving world of seamless travel.")).includes('ai_phrasing'));
    assert.ok(codes(capOf("It's not just a bag, it's a lifestyle.")).includes('ai_structure'));
  });
  test('generic calls to action in the CTA and at the end of captions, not the middle', () => {
    assert.ok(codes({ hook: '', cta: 'Click the link in bio!', captions: [] }).includes('generic_cta'));
    assert.ok(codes(capOf('We make bags. Follow for more!')).includes('generic_cta'));
    assert.ok(!codes(capOf(`Follow for more is what everyone says. ${'x'.repeat(200)} Bags are made by hand in Pune.`)).includes('generic_cta'));
    assert.ok(codes({ hook: '', cta: 'Shop now', captions: [] }).includes('weak_cta'));
    assert.ok(!codes({ hook: '', cta: 'Shop the 38L carry-on', captions: [] }).includes('weak_cta'));
  });
  test('unnamed authority', () => {
    assert.ok(codes(capOf('Studies show that heavy bags hurt.')).includes('vague_authority'));
  });
  test('specific, human copy is not flagged', () => {
    const good = { hook: 'The strap that finally stopped my shoulder going numb', cta: 'Get the 38L carry-on before the 15th', captions: [{ platform: 'instagram', text: 'We moved the load to the hips. Two layers of foam, a 4 mm spacer mesh, and a zip that survived a monsoon in Goa. 38L, 1.1 kg.' }] };
    assert.deepEqual(codes(good, { grounding: '38L 1.1 kg 4 mm 15' }), []);
  });
  test('"journey" or "premium" used once in a normal sentence do not trip anything', () => {
    assert.deepEqual(codes(capOf('Our leather ages well. A premium finish needs oil twice a year, and the journey from tannery to shelf is eleven days.')), []);
  });
});

describe('unsupported statistics', () => {
  test('a figure that is not in the business facts is flagged; one that is, is not', () => {
    assert.deepEqual(codes(capOf('Boost sales by 300% in a week.'), { grounding: 'We sell bags.' }), ['unsupported_stat']);
    assert.deepEqual(codes(capOf('Boost sales by 300% in a week.'), { grounding: 'Customers saw a 300% rise.' }), []);
    for (const t of ['9 out of 10 customers agree', '3x faster checkout', '12,000+ happy customers', '45 percent lighter']) assert.ok(codes(capOf(t), { grounding: '' }).includes('unsupported_stat'), t);
  });
  test('every figure in a claim must be in the facts, not just one of them', () => {
    assert.deepEqual(codes(capOf('Up from 20% to 80% satisfaction'), { grounding: 'Satisfaction is at 80%.' }), ['unsupported_stat']);
    assert.ok(codes(capOf('9 out of 10 agree'), { grounding: 'We ship 10 items.' }).includes('unsupported_stat'));
    assert.deepEqual(codes(capOf('9 out of 10 agree'), { grounding: 'Survey: 9 out of 10, n=10.' }), []);
  });
  test('plain numbers that are not evidence are left alone', () => {
    assert.deepEqual(codes(capOf('Opens at 9 on 15 March. 38L, 2 pockets.'), { grounding: '' }), []);
  });
});

describe('the generic verdict', () => {
  test('one medium finding is a blemish, a pile of them (or one high one) is generic', () => {
    const minor = assess({ subject: capOf('Unlock your potential today.') });
    assert.equal(minor.generic, false); assert.deepEqual(minor.notes, []); assert.equal(minor.findings.length, 1);
    assert.equal(assess({ subject: hookOf('Did you know bags are heavy?') }).generic, true);
    const several = assess({ subject: capOf('Unlock your potential, premium quality, and look no further. Follow for more!') });
    assert.equal(several.generic, true); assert.equal(several.message, MESSAGE);
  });
  test('a very generic opinion from the judge model is enough on its own, and an unconcerned one adds nothing', () => {
    assert.equal(assess({ subject: capOf('We hand-stitch each bag in Pune.'), model: { score: 8, reason: 'Could be any brand' } }).generic, true);
    assert.equal(assess({ subject: capOf('We hand-stitch each bag in Pune.'), model: { score: 3, reason: 'Specific' } }).generic, false);
    assert.equal(assess({ subject: capOf('We hand-stitch each bag in Pune.'), model: { score: 'abc' } }).generic, false);
  });
  test('words the brand uses on purpose are allowed', () => {
    assert.equal(assess({ subject: hookOf('Did you know our zips are YKK?'), allow: ['did you know'] }).generic, false);
  });
  test('notes quote the offending phrase, are short, and say what to do', () => {
    const a = assess({ subject: hookOf('Here are 5 ways to pack lighter and you will not believe it') });
    assert.match(a.notes[0], /^Anti-generic \(hook\): "Here are 5 ways"/); assert.ok(a.notes.every((n) => n.length < 260));
    assert.equal(a.hookIssue, true);
    assert.equal(assess({ subject: capOf('Did you know bags are heavy?') }).hookIssue, false);
  });
  test('the phrase is cleaned and capped, so model text cannot smuggle markup into a prompt', () => {
    const long = `Did you know <script>${'a'.repeat(200)}</script>`;
    const f = detect(hookOf(long))[0];
    assert.ok(f.phrase.length <= 60); assert.ok(!/[<>]/.test(f.phrase));
  });
  test('scoreOf and isGeneric agree on the threshold', () => {
    assert.equal(isGeneric([{ weight: 1.5 }, { weight: 1.5 }]), true); assert.equal(isGeneric([{ weight: 1.5 }, { weight: 1 }]), false);
    assert.equal(scoreOf([]), 0);
  });
});

describe('repetition against what was already published', () => {
  const recent = { hooks: ['Your bag is badly balanced', 'Stop overpacking and relax', 'Stop overpacking and start living', 'Stop overpacking now'], captions: ['We hand-stitch every strap in Pune using two layers of foam and a spacer mesh so the weight sits on your hips and not on your shoulders at all'] };
  test('a hook that differs by a word is still a repeat; an unrelated one is not', () => {
    assert.deepEqual(findRepetition({ hook: 'Your bag is badly balanced today', captions: [] }, recent).map((x) => x.code), ['repeated_hook']);
    assert.deepEqual(findRepetition({ hook: 'A bag that carries like a backpack', captions: [] }, recent), []);
  });
  test('very short captions are not compared', () => {
    const short = 'Pack light and travel well, every single day';
    assert.deepEqual(findRepetition({ hook: '', captions: [{ text: short }] }, { captions: [short] }), []);
  });
  test('a near-identical hook is a repeat', () => {
    const f = findRepetition({ hook: 'Your bag is badly balanced!', captions: [] }, recent);
    assert.deepEqual(f.map((x) => x.code), ['repeated_hook']); assert.equal(f[0].severity, 'high');
  });
  test('the same three opening words in two recent hooks is a habit; once is not', () => {
    assert.deepEqual(findRepetition({ hook: 'Stop overpacking and breathe', captions: [] }, recent).map((x) => x.code), ['repeated_opener']);
    assert.deepEqual(findRepetition({ hook: 'Stop overpacking and breathe', captions: [] }, { hooks: ['Stop overpacking and relax'] }), []);
  });
  test('a caption that restates an earlier one is a repeat; a different one is not; short ones are ignored', () => {
    const again = 'We hand-stitch every strap in Pune using two layers of foam and a spacer mesh so the weight sits on your hips, not your shoulders, ever.';
    assert.deepEqual(findRepetition({ hook: '', captions: [{ text: again }] }, recent).map((x) => x.code), ['repeated_content']);
    assert.deepEqual(findRepetition({ hook: '', captions: [{ text: 'The zip survived a monsoon in Goa, a week of Delhi dust and one very enthusiastic toddler, and it still glides open with a single finger.' }] }, recent), []);
    assert.deepEqual(findRepetition({ hook: '', captions: [{ text: 'Pack less.' }] }, { captions: ['Pack less.'] }), []);
  });
  test('no history means no findings', () => {
    assert.deepEqual(findRepetition({ hook: 'x y z w', captions: [] }, {}), []);
    assert.deepEqual(findRepetition({ hook: 'x y z w', captions: [] }), []);
  });
});

describe('in the judge', () => {
  const ok = (extra = {}) => JSON.stringify({ metrics: Object.fromEntries(Object.keys(R.CONTENT_METRICS).map((k) => [k, { score: 9, reason: 'r', fix: 'f' }])), ...extra });
  const ai = (answer) => ({ calls: [], generateText: async function g(o) { this.calls.push(o); return answer; } });
  const clean = { kind: 'post', topic: 't', hook: 'The strap that stopped my numb shoulder', cta: 'Get the 38L pack', captions: [{ platform: 'instagram', text: 'Two layers of foam, hip-borne load.' }] };
  test('generic copy cannot pass even when every metric is a 9', async () => {
    const res = await judgeContent({ ai: ai(ok()), subject: { ...clean, hook: 'Did you know bags are heavy?' }, facts: '', antiGeneric: true });
    assert.equal(res.sheet.verdict, 'improve'); assert.equal(res.sheet.passed, false); assert.ok(res.sheet.floors.includes('generic_copy'));
    assert.equal(res.sheet.generic.message, MESSAGE); assert.equal(res.sheet.generic.findings[0].code, 'did_you_know');
    assert.match(S.improvementNotes(res.sheet)[0], /^Anti-generic \(hook\)/);
  });
  test('specific copy keeps its verdict and has no message', async () => {
    const res = await judgeContent({ ai: ai(ok()), subject: clean, facts: '', antiGeneric: true });
    assert.equal(res.sheet.verdict, 'strong'); assert.equal(res.sheet.generic.generic, false); assert.equal(res.sheet.generic.message, null);
  });
  test('the model\'s own "generic" opinion counts, and a missing or broken one is ignored', async () => {
    const m = await judgeContent({ ai: ai(ok({ generic: { score: 9, reason: 'Interchangeable with any bag brand' } })), subject: clean, facts: '', antiGeneric: true });
    assert.equal(m.sheet.passed, false); assert.match(S.improvementNotes(m.sheet).join(' '), /could be about any business/);
    for (const g of [undefined, null, 'x', { score: 'high' }, []]) assert.equal((await judgeContent({ ai: ai(ok({ generic: g })), subject: clean, facts: '', antiGeneric: true })).sheet.passed, true);
  });
  test('the prompt asks for the generic verdict, and switching the check off removes its effect', async () => {
    const a = ai(ok()); const res = await judgeContent({ ai: a, subject: { ...clean, hook: 'Did you know bags are heavy?' }, facts: '', antiGeneric: false });
    assert.match(a.calls[0].system, /"generic"/); assert.equal(res.sheet.generic, undefined); assert.equal(res.sheet.passed, true);
  });
  test('statistics are checked against the facts the judge was given', async () => {
    const subj = { ...clean, captions: [{ platform: 'instagram', text: 'Cuts weight by 40%.' }] };
    assert.equal((await judgeContent({ ai: ai(ok()), subject: subj, facts: 'No figures here.', antiGeneric: true })).sheet.passed, false);
    assert.equal((await judgeContent({ ai: ai(ok()), subject: subj, facts: 'Our pack cuts weight by 40%.', antiGeneric: true })).sheet.passed, true);
  });
  test('repetition counts when history is supplied', async () => {
    const res = await judgeContent({ ai: ai(ok()), subject: clean, facts: '', antiGeneric: true, recent: { hooks: ['The strap that stopped my numb shoulder'], captions: [] } });
    assert.equal(res.sheet.passed, false); assert.equal(res.sheet.generic.findings[0].code, 'repeated_hook');
  });
  test('applyGeneric leaves a draft that is already failing as it is', () => {
    const sheet = S.buildSheet(R.CONTENT_METRICS, Object.fromEntries(Object.keys(R.CONTENT_METRICS).map((k) => [k, { score: 5 }])));
    applyGeneric(sheet, { generic: true }); assert.equal(sheet.verdict, 'reject');
  });
  test('between two equal drafts the less generic one wins; a passing one beats a failing one', () => {
    const a = { overall: 7, passed: false, generic: { score: 1.5 } }; const b = { overall: 7, passed: false, generic: { score: 4.5 } };
    assert.equal(S.better(a, b), true); assert.equal(S.better(b, a), false);
    assert.equal(S.better({ overall: 7.6, passed: true }, { overall: 8, passed: false }), true);
  });
});
