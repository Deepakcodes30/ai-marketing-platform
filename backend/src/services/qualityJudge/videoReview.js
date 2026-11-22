// Video-specific quality review. Pure: a script, the shots built from it and (after rendering) what was measured in, findings out.
//
// What this CAN check honestly, because it is structure and measurement, not taste:
//   scene coverage (every script line became a shot), a hook that lands in the first seconds and is what the first frame shows, pacing (words against seconds),
//   caption/voiceover alignment and caption length at phone size, product named, unverified promises (the claim guard), and, once rendered, real duration and audio.
// What it cannot: these videos are slideshow-style (a typographic card per scene, not footage), so "does the picture show the product" or "is the footage
// continuous" has nothing to judge. Those are listed in `notChecked` so the review never implies more than it did.
const { checkClaims } = require('./claims');
const { RUBRIC_VERSION } = require('./rubrics');

const WORDS_PER_SECOND = 2.3; // the narration pace the video builder itself assumes
const MIN_SHOT_SECONDS = 3;
const CAPTION_WIDTH = 40; // characters per caption line (the renderer wraps at this)
const CAPTION_MAX_LINES = 3; // more than this and the caption box covers the picture
const CARD_WIDTH = 24; // characters per line on a scene card
const CARD_MAX_LINES = 5;
const SHORT_FORM = { min: 7, max: 60 }; // seconds; Reels, TikTok and Shorts
const PASS_BELOW = 6; // any applicable metric under this makes the review "needs review"

const METRICS = {
  scene_coverage: { label: 'Scene coverage', weight: 1.25 },
  hook_timing: { label: 'Hook in the first seconds', weight: 1.5 },
  pacing: { label: 'Pacing', weight: 1 },
  caption_alignment: { label: 'Caption and voiceover alignment', weight: 1 },
  mobile_readability: { label: 'Mobile readability', weight: 1 },
  product_identity: { label: 'Product named', weight: 0.75 },
  audio_duration: { label: 'Audio and duration', weight: 1.25 },
};

const words = (t) => String(t || '').trim().split(/\s+/).filter(Boolean);
const linesFor = (text, width) => { let n = 0; let cur = ''; for (const w of words(text)) { const test = cur ? `${cur} ${w}` : w; if (test.length > width && cur) { n += 1; cur = w; } else cur = test; } return cur ? n + 1 : n; };
// "0-3s", "3s", "5-8 seconds" -> seconds, or null when the script gave none
const secondsOf = (d) => {
  const m = String(d || '').match(/(\d+(?:\.\d+)?)\s*(?:-|–|to)\s*(\d+(?:\.\d+)?)/);
  if (m) return Math.max(0, Number(m[2]) - Number(m[1])) || null;
  const s = String(d || '').match(/(\d+(?:\.\d+)?)\s*s/i);
  return s ? Number(s[1]) : null;
};
const clamp = (n) => Math.max(0, Math.min(10, Math.round(n * 10) / 10));

// script: { hook, scenes: [{ visual, voiceover, duration }], cta }   shots: what the builder made of it (hook, each scene, cta)
// opts: { productName, captions (default true), voiceover, measured: { durationSec, hasAudio, shotSeconds[] }, facts (the context pack's facts, for the claim guard) }
const reviewVideo = (script, shots, opts = {}) => {
  const s = script || {};
  const scenes = Array.isArray(s.scenes) ? s.scenes : [];
  const list = Array.isArray(shots) ? shots : [];
  const captions = opts.captions !== false;
  const measured = opts.measured || null;
  const metrics = {};
  const set = (key, score, fix = null) => { metrics[key] = { label: METRICS[key].label, score: clamp(score), fix: score < 8 ? fix : null, applicable: true }; };
  const skip = (key) => { metrics[key] = { label: METRICS[key].label, score: null, fix: null, applicable: false }; };

  // 1. every line of the script must have become a shot, and no scene may be empty
  const expected = (s.hook ? 1 : 0) + scenes.length + (s.cta ? 1 : 0);
  const empty = scenes.filter((x) => !String((x && (x.voiceover || x.visual)) || '').trim()).length;
  if (expected === 0) set('scene_coverage', 0, 'The script has no hook, scenes or call to action.');
  else {
    let score = 10;
    if (list.length < expected) score -= 6;
    score -= Math.min(5, empty * 2.5);
    if (scenes.length < 2) score = Math.min(score, 5);
    if (scenes.length > 8) score = Math.min(score, 6);
    set('scene_coverage', score, scenes.length < 2 ? 'Add at least two scenes so the video has a beginning, a middle and a call to action.' : empty ? 'Fill in or remove the empty scenes.' : list.length < expected ? 'Some script lines did not become shots.' : 'Keep short videos to eight scenes or fewer.');
  }

  // 2. the hook is short enough to land in about three seconds, and the first frame shows it instead of a label
  if (!s.hook) set('hook_timing', 2, 'Add an opening line that works in the first two seconds.');
  else {
    const n = words(s.hook).length;
    let score = n <= 7 ? 10 : n <= 10 ? 8 : n <= 14 ? 6 : 3;
    const first = list[0];
    if (first && /^opening hook$/i.test(String(first.visual || '').trim())) score = Math.min(score, 4);
    if (measured && measured.shotSeconds && measured.shotSeconds[0] > 5) score = Math.min(score, 5);
    set('hook_timing', score, first && /^opening hook$/i.test(String(first.visual || '').trim()) ? 'The first frame shows the label "Opening hook" instead of the hook itself.' : `The hook is ${n} words: about ${Math.round(n / WORDS_PER_SECOND)} seconds to say. Cut it to seven words or fewer so it lands straight away.`);
  }

  // 3. words against seconds: scene by scene where the script gave durations, and the whole length for short-form
  const lines = scenes.map((x) => ({ n: words(x && x.voiceover).length, sec: secondsOf(x && x.duration) })).filter((x) => x.n > 0);
  const spoken = (s.hook ? words(s.hook).length : 0) + lines.reduce((a, x) => a + x.n, 0) + (s.cta ? words(s.cta).length : 0);
  if (!spoken) skip('pacing');
  else {
    let score = 10; let fix = null;
    const rushed = lines.filter((x) => x.sec && x.n / x.sec > 3.6).length;
    const slow = lines.filter((x) => x.sec && x.n / x.sec < 0.8 && x.sec >= 4).length;
    if (rushed) { score -= Math.min(5, rushed * 2.5); fix = `${rushed} scene${rushed > 1 ? 's have' : ' has'} more words than the time allows: shorten the line or lengthen the scene.`; }
    if (slow) { score -= Math.min(3, slow * 1.5); fix = fix || `${slow} scene${slow > 1 ? 's are' : ' is'} mostly silence: add to the line or shorten the scene.`; }
    const total = (measured && measured.durationSec) || Math.max(spoken / WORDS_PER_SECOND, list.length * MIN_SHOT_SECONDS * 0.6);
    if (total > SHORT_FORM.max) { score = Math.min(score, 5); fix = `At about ${Math.round(total)} seconds it is longer than Reels, TikTok and Shorts viewers stay for: aim for under ${SHORT_FORM.max}.`; }
    else if (total < SHORT_FORM.min) { score = Math.min(score, 5); fix = `At about ${Math.round(total)} seconds it is too short to say anything: aim for at least ${SHORT_FORM.min}.`; }
    set('pacing', score, fix);
  }

  // 4. captions are the voiceover, and short enough not to cover the picture
  if (!captions) skip('caption_alignment');
  else {
    const spokenLines = [s.hook, ...scenes.map((x) => x && x.voiceover), s.cta].filter(Boolean);
    const tooLong = spokenLines.filter((t) => linesFor(t, CAPTION_WIDTH) > CAPTION_MAX_LINES).length;
    const drift = list.filter((sh, i) => sh && sh.voiceover && spokenLines[i] !== undefined && String(sh.voiceover).trim() !== String(spokenLines[i]).trim()).length;
    set('caption_alignment', 10 - Math.min(6, tooLong * 3) - Math.min(4, drift * 2), tooLong ? `${tooLong} caption${tooLong > 1 ? 's run' : ' runs'} past ${CAPTION_MAX_LINES} lines and would cover the picture: shorten the voiceover line.` : 'A caption does not match its voiceover line.');
  }

  // 5. the words drawn on each card fit at phone size
  const cards = list.map((sh) => String((sh && sh.visual) || '')).filter(Boolean);
  if (!cards.length) skip('mobile_readability');
  else {
    const over = cards.filter((t) => linesFor(t, CARD_WIDTH) > CARD_MAX_LINES).length;
    set('mobile_readability', 10 - Math.min(7, over * 3.5), `${over} scene card${over > 1 ? 's carry' : ' carries'} too much text for a phone screen: describe the scene in a few words.`);
  }

  // 6. the product is named somewhere, when one was chosen
  if (!opts.productName) skip('product_identity');
  else {
    const all = [s.hook, s.cta, ...scenes.map((x) => `${x && x.visual} ${x && x.voiceover}`)].join(' ').toLowerCase();
    set('product_identity', all.includes(String(opts.productName).toLowerCase()) ? 10 : 5, `${opts.productName} is never named: say what is being shown at least once.`);
  }

  // 7. real duration and audio, once the video exists
  if (!measured) skip('audio_duration');
  else {
    let score = 10; let fix = null;
    if (opts.voiceover && measured.hasAudio === false) { score = 0; fix = 'A voiceover was asked for but the video has no audio.'; }
    else if (!opts.voiceover && measured.hasAudio === true && !opts.music) { score = Math.min(score, 7); fix = 'The video has an audio track although no voiceover or music was added.'; }
    if (measured.durationSec != null) {
      if (measured.durationSec < 3) { score = Math.min(score, 2); fix = fix || 'The finished video is under three seconds.'; }
      else if (measured.durationSec > 90) { score = Math.min(score, 4); fix = fix || 'The finished video is longer than 90 seconds.'; }
    }
    set('audio_duration', score, fix);
  }

  // the claim guard over everything said or shown
  const copy = [s.hook, s.cta, ...scenes.map((x) => `${(x && x.visual) || ''}. ${(x && x.voiceover) || ''}`)].filter(Boolean).join('\n');
  const claims = opts.facts ? checkClaims(copy, opts.facts) : { blocked: [], warnings: [], checked: false };

  const applicable = Object.entries(metrics).filter(([, m]) => m.applicable);
  const totalWeight = applicable.reduce((a, [k]) => a + METRICS[k].weight, 0) || 1;
  const overall = Math.round((applicable.reduce((a, [k, m]) => a + m.score * METRICS[k].weight, 0) / totalWeight) * 10) / 10;
  const weak = applicable.filter(([, m]) => m.score < PASS_BELOW).sort((a, b) => a[1].score - b[1].score);
  let status = 'passed';
  if (weak.length || overall < 7) status = 'needs_review';
  if (claims.blocked.length || (metrics.audio_duration.applicable && metrics.audio_duration.score === 0) || (metrics.scene_coverage.score === 0)) status = 'failed';

  const reasons = [
    ...claims.blocked.slice(0, 3).map((c) => c.reason),
    ...weak.slice(0, 3).map(([, m]) => `${m.label} ${m.score}/10${m.fix ? `: ${m.fix}` : ''}`),
  ];
  return {
    reviewKind: 'automatic',
    status, overall, metrics, reasons, claims: { blocked: claims.blocked.map((c) => ({ type: c.type, text: c.text })), warnings: claims.warnings.map((c) => ({ type: c.type, text: c.text })) },
    weakest: weak.map(([k]) => k), measured: measured || null, rubricVersion: `${RUBRIC_VERSION}+video-1`,
    notChecked: [
      'What the picture shows: these videos are slideshow-style text cards, not footage, so product appearance and visual continuity cannot be judged.',
      'Brand colours and style: every card uses the same fixed background colours.',
    ],
  };
};

module.exports = { reviewVideo, secondsOf, linesFor, METRICS, WORDS_PER_SECOND };
