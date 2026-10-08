// Repetition against what the business has already published: the same hook again, the same opening move over and over, a caption that mostly restates an earlier one.
const { norm, clip } = require('./detect');
const { WEIGHTS } = require('./patterns');

const words = (s) => norm(s).toLowerCase().replace(/[^\p{L}\p{N}\s']/gu, ' ').split(/\s+/).filter(Boolean);
const jaccard = (a, b) => { if (!a.size || !b.size) return 0; let i = 0; for (const x of a) if (b.has(x)) i += 1; return i / (a.size + b.size - i); };
const shingles = (ws, n = 3) => { const out = new Set(); for (let i = 0; i + n <= ws.length; i += 1) out.add(ws.slice(i, i + n).join(' ')); return out; };

const OPENER_WORDS = 3;
const SAME_HOOK = 0.7; // word overlap at which two hooks are "the same hook"
const SAME_BODY = 0.4; // 3-word-phrase overlap at which a caption restates an earlier one
const OPENER_REPEATS = 2; // the same first three words in this many recent hooks is a habit
const MIN_WORDS_BODY = 12;

// recent: { hooks: [string], captions: [string] }
const findRepetition = (subject, recent = {}) => {
  const findings = [];
  const hooks = (recent.hooks || []).map(norm).filter(Boolean);
  const captions = (recent.captions || []).map(norm).filter(Boolean);
  const hook = norm(subject.hook);

  if (hook) {
    const hw = words(hook);
    const hset = new Set(hw);
    const same = hooks.find((h) => jaccard(hset, new Set(words(h))) >= SAME_HOOK);
    if (same) findings.push({ code: 'repeated_hook', category: 'repetition', severity: 'high', weight: WEIGHTS.high, phrase: clip(hook), where: 'hook', note: 'this hook is almost identical to one already published; take a different angle on the topic' });
    else if (hw.length >= OPENER_WORDS) {
      const opener = hw.slice(0, OPENER_WORDS).join(' ');
      const n = hooks.filter((h) => words(h).slice(0, OPENER_WORDS).join(' ') === opener).length;
      if (n >= OPENER_REPEATS) findings.push({ code: 'repeated_opener', category: 'repetition', severity: 'medium', weight: WEIGHTS.medium, phrase: clip(hw.slice(0, OPENER_WORDS).join(' ')), where: 'hook', note: `recent hooks keep starting this way; open differently` });
    }
  }

  for (const c of subject.captions || []) {
    const cw = words(c && c.text);
    if (cw.length < MIN_WORDS_BODY) continue;
    const cs = shingles(cw);
    const hit = captions.find((p) => { const pw = words(p); return pw.length >= MIN_WORDS_BODY && jaccard(cs, shingles(pw)) >= SAME_BODY; });
    if (hit) { findings.push({ code: 'repeated_content', category: 'repetition', severity: 'high', weight: WEIGHTS.high, phrase: clip(c.text), where: 'caption', note: 'this caption restates an earlier post; say something this business has not said before' }); break; }
  }
  return findings;
};

module.exports = { findRepetition, jaccard, shingles, words, SAME_HOOK, SAME_BODY, OPENER_REPEATS };
