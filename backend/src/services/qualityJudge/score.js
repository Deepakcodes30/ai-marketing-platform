// Turns per-metric scores into one verdict, and measures the creative metrics that do not need anyone's opinion.
// The model only ever supplies its own opinion of each metric; the average, the verdict and every measured number are computed here.
const sharp = require('sharp');
const { verdictFor, passes, FLOORS, VERDICTS } = require('./rubrics');
const { claimNotes } = require('./claims');

const round1 = (n) => Math.round(n * 10) / 10;
const clampScore = (n) => Math.min(10, Math.max(0, Math.round(Number(n) * 2) / 2)); // 0-10 in halves
const cleanText = (s, max) => (typeof s === 'string' ? s.replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, max) : '');

// metrics: { key: { score, reason?, fix?, basis? } } for the metrics that apply. Returns the sheet.
const buildSheet = (rubric, metrics) => {
  const keys = Object.keys(metrics).filter((k) => rubric[k] && Number.isFinite(metrics[k].score));
  if (!keys.length) return null;
  const totalWeight = keys.reduce((a, k) => a + rubric[k].weight, 0);
  const overall = round1(keys.reduce((a, k) => a + metrics[k].score * rubric[k].weight, 0) / totalWeight);
  let verdict = verdictFor(overall);
  const floors = [];
  const weak = keys.filter((k) => metrics[k].score < FLOORS.weakMetric);
  if (weak.length && (verdict === 'acceptable' || verdict === 'strong')) { verdict = 'improve'; floors.push(...weak.map((k) => `${k}_below_${FLOORS.weakMetric}`)); }
  if (metrics.product_accuracy && metrics.product_accuracy.score < FLOORS.productAccuracyReject && verdict !== 'reject') { verdict = 'reject'; floors.push('product_accuracy_below_5'); }
  const out = {};
  for (const k of keys) out[k] = { score: metrics[k].score, label: rubric[k].label, reason: cleanText(metrics[k].reason, 200), fix: cleanText(metrics[k].fix, 200), basis: metrics[k].basis || 'model' };
  const weakest = [...keys].sort((a, b) => metrics[a].score - metrics[b].score).slice(0, 3);
  return { overall, verdict, passed: passes(verdict), metrics: out, weakest, floors, partial: keys.length < Object.keys(rubric).length };
};

// The editorial notes handed back to the generator: the fixes the judge proposed for the weakest metrics that actually scored low.
// Anti-generic notes come first: they name the exact phrases to remove.
const improvementNotes = (sheet, below = 8) => [
  ...claimNotes(sheet.claims), // an unsupported promise is the first thing to remove
  ...(sheet.generic && sheet.generic.notes ? sheet.generic.notes : []),
  ...(sheet.repetition && sheet.repetition.notes ? sheet.repetition.notes : []),
  ...sheet.weakest
    .filter((k) => sheet.metrics[k].score < below)
    .map((k) => `${sheet.metrics[k].label} (${sheet.metrics[k].score}/10): ${sheet.metrics[k].fix || sheet.metrics[k].reason || 'improve this'}`),
];

// A draft that passes beats one that does not; then the higher score; then the less generic one.
const better = (a, b) => {
  if (!b) return true;
  const blocked = (s) => (s.claims && s.claims.blocked ? s.claims.blocked.length : 0);
  if (blocked(a) !== blocked(b)) return blocked(a) < blocked(b); // fewer unsupported claims beats everything else
  if (a.passed !== b.passed) return a.passed;
  if (a.overall !== b.overall) return a.overall > b.overall;
  return ((a.generic && a.generic.score) || 0) < ((b.generic && b.generic.score) || 0);
};

// ------------------------------------------------------------------ measured creative metrics

// Readability from the text contrast actually achieved, whether the headline fit, and how calm the text area was.
const measuredReadability = ({ contrast, truncated, busy, hasText }) => {
  if (!hasText) return { score: 8, basis: 'no_text' };
  let s = contrast >= 7 ? 10 : contrast >= 4.5 ? 7.5 + ((contrast - 4.5) / 2.5) * 2.5 : Math.max(0, (contrast / 4.5) * 4);
  if (truncated) s -= 3;
  if (busy) s -= 1.5;
  return { score: clampScore(Math.max(0, s)), basis: 'measured' };
};

// Mobile suitability from how big the headline is relative to the frame (a feed is seen small), its length, and whether anything was cut off.
const measuredMobile = ({ headlineSize, minSide, truncated, headlineChars, hasText }) => {
  if (!hasText) return { score: 8, basis: 'no_text' };
  const rel = headlineSize / minSide;
  let s = rel >= 0.07 ? 10 : rel >= 0.05 ? 8 + ((rel - 0.05) / 0.02) * 2 : rel >= 0.035 ? 6 + ((rel - 0.035) / 0.015) * 2 : Math.max(2, (rel / 0.035) * 6);
  if (truncated) s = Math.min(s, 4);
  if (headlineChars > 90) s -= 1;
  return { score: clampScore(Math.max(0, s)), basis: 'measured' };
};

// A 64-bit difference hash (9x8 grayscale, left pixel brighter than right), as 16 hex characters.
const dHash = async (buffer) => {
  const { data } = await sharp(buffer).grayscale().resize(9, 8, { fit: 'fill' }).raw().toBuffer({ resolveWithObject: true });
  let bits = '';
  for (let y = 0; y < 8; y += 1) for (let x = 0; x < 8; x += 1) bits += data[y * 9 + x] > data[y * 9 + x + 1] ? '1' : '0';
  let hex = '';
  for (let i = 0; i < 64; i += 4) hex += parseInt(bits.slice(i, i + 4), 2).toString(16);
  return hex;
};
const hamming = (a, b) => {
  let d = 0;
  for (let i = 0; i < 16; i += 1) { let x = parseInt(a[i], 16) ^ parseInt(b[i], 16); while (x) { d += x & 1; x >>= 1; } }
  return d;
};

// How different this picture is from the most similar of the business's recent ones.
const measuredDifferentiation = (hash, recentHashes) => {
  const recent = (recentHashes || []).filter((h) => typeof h === 'string' && /^[0-9a-f]{16}$/.test(h));
  if (!hash || !recent.length) return { score: 8, basis: 'no_history' };
  const nearest = Math.min(...recent.map((h) => hamming(hash, h)));
  const s = nearest >= 20 ? 10 : nearest >= 12 ? 7.5 + ((nearest - 12) / 8) * 2.5 : nearest >= 6 ? 5 + ((nearest - 6) / 6) * 2.5 : Math.max(1, (nearest / 6) * 5);
  return { score: clampScore(s), basis: 'measured', nearest };
};

// Continuity of a carousel's swipe, from how it was actually built.
const measuredContinuity = (continuity) => {
  if (!continuity) return null;
  if (continuity.mode === 'master' && continuity.totalSeams > 0) return { score: clampScore(5 + 5 * (continuity.continuousSeams / continuity.totalSeams)), basis: 'measured' };
  if (continuity.mode === 'master') return { score: 9, basis: 'measured' };
  return { score: continuity.reason === 'backdrop_unavailable' ? 6.5 : 7, basis: 'measured' };
};

module.exports = {
  buildSheet, improvementNotes, better, passes, cleanText, clampScore, round1, VERDICTS,
  measuredReadability, measuredMobile, measuredDifferentiation, measuredContinuity, dHash, hamming,
};
