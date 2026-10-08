// Small deterministic classifiers: what shape a hook has, and normal forms for CTAs, formats and topics, so "the same" can be counted.
const clean = (s, max) => (typeof s === 'string' ? s.replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, max) : '');
const plain = (s) => clean(String(s == null ? '' : s).replace(/[‘’]/g, "'"), 400).toLowerCase();
const wordsOf = (s) => plain(s).replace(/[^\p{L}\p{N}\s']/gu, ' ').split(/\s+/).filter(Boolean);

const NUMBER_WORDS = 'one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve';
const SHAPES = {
  list_promise: 'a numbered list promise',
  how_to: '"How to..."',
  question: 'a question',
  why_explainer: '"Why..." explainer',
  warning: 'a mistake / myth / "stop" warning',
  story: 'a first-person story',
  statistic: 'a statistic',
  statement: 'a plain statement',
};

// First match wins, in this order.
const hookShape = (text) => {
  const t = plain(text);
  if (!t) return null;
  if (new RegExp(`^(?:here (?:are|is)|these are|top\\s+)?\\s*(?:\\d+|${NUMBER_WORDS})\\s+(?:\\w+\\s+){0,2}?(?:ways|tips|reasons|things|secrets|hacks|steps|mistakes|tricks|ideas|signs|myths|lessons|questions)\\b`).test(t)) return 'list_promise';
  if (/^how to\b/.test(t)) return 'how_to';
  if (t.includes('?')) return 'question';
  if (/^why\b/.test(t)) return 'why_explainer';
  if (/\b(mistakes?|myths?|wrong|stop|never|avoid|don't|worst|ruin|killing)\b/.test(t)) return 'warning';
  if (/^(?:i|i'm|i've|we|we've|my|our|when i|last (?:week|month|year))\b/.test(t)) return 'story';
  if (/\d+(?:\.\d+)?\s?(?:%|percent|x\b|times)|\b\d{2,}\b/.test(t)) return 'statistic';
  return 'statement';
};

const ctaKey = (cta) => wordsOf(cta).join(' ').slice(0, 80);
const formatKey = (format) => wordsOf(format).join(' ').replace(/\b(?:static )?(?:post|image)\b/, 'post').trim();
const STOP = new Set(['the', 'a', 'an', 'of', 'to', 'for', 'and', 'in', 'on', 'your', 'you', 'is', 'are', 'why', 'how', 'what', 'with', 'that', 'this', 'it', 'its', 'our', 'we', 'be', 'at', 'by', 'from']);
// A light English stemmer: enough that carrying/carry/carries, packs/packing, bags/bag meet. Not linguistics.
const stem = (w) => {
  if (w.length <= 3) return w;
  const undouble = (b) => (/(.)\1$/.test(b) ? b.slice(0, -1) : b);
  if (w.length > 4 && w.endsWith('ies')) return `${w.slice(0, -3)}y`;
  if (w.length > 5 && w.endsWith('ing')) return undouble(w.slice(0, -3));
  if (w.length > 4 && w.endsWith('ed')) return undouble(w.slice(0, -2));
  if (w.length > 4 && /(?:sses|xes|ches|shes)$/.test(w)) return w.slice(0, -2);
  if (w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1);
  return w;
};
const topicWords = (topic) => new Set(wordsOf(topic).filter((w) => w.length > 2 && !STOP.has(w)).map(stem));
const overlap = (a, b) => { if (!a.size || !b.size) return 0; let i = 0; for (const x of a) if (b.has(x)) i += 1; return i / Math.min(a.size, b.size); };
const openerKey = (text, n = 3) => wordsOf(text).slice(0, n).join(' ');

module.exports = { clean, plain, wordsOf, hookShape, SHAPES, ctaKey, formatKey, topicWords, overlap, openerKey, stem, STOP };
