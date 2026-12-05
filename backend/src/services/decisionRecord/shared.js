// Pieces shared by the Meta and Google AI Decision Records.
//
// What is "recorded" and what is "the AI's words" is kept apart on purpose. Facts (the budget, the targeting, the data that was fed in, the versions) are written by the
// platform from what actually happened. The REASONS are the AI's own account of why, written in the same generation step, and are labelled as such. Confidence is computed
// from evidence, never asked of the AI, because a model's own stated confidence is not evidence.
const MAX_WHY_LENGTH = 700;
const MAX_RISK_LENGTH = 240;
const MAX_AI_RISKS = 5;

const clean = (value, max) => {
  if (typeof value !== 'string') return null;
  const text = value.replace(/\s+/g, ' ').trim();
  return text ? text.slice(0, max) : null;
};

// The AI is asked for reasons alongside the campaign. Anything missing stays null (shown as "no reason given") rather than being invented, and a missing
// explanation never blocks a campaign.
const sanitizeReasoning = (raw, keys) => {
  const source = raw && typeof raw === 'object' ? raw : {};
  const out = {};
  keys.forEach((key) => { out[key] = clean(source[key], MAX_WHY_LENGTH); });
  out.risks = (Array.isArray(source.risks) ? source.risks : []).map((r) => clean(r, MAX_RISK_LENGTH)).filter(Boolean).slice(0, MAX_AI_RISKS);
  return out;
};

// factors: [{ key, label, points, max, note, applicable? }]. A factor that does not apply (e.g. conversion tracking for an awareness campaign) is left out of the total
// instead of being counted as a free point.
const scoreConfidence = (factors) => {
  const counted = factors.filter((f) => f.applicable !== false);
  const score = counted.reduce((sum, f) => sum + f.points, 0);
  const max = counted.reduce((sum, f) => sum + f.max, 0);
  const ratio = max > 0 ? score / max : 0;
  const level = ratio >= 0.7 ? 'high' : ratio >= 0.4 ? 'medium' : 'low';
  return {
    level,
    score,
    max,
    basis: 'Computed from the evidence available for this campaign, not stated by the AI.',
    factors: counted.map((f) => ({ key: f.key, label: f.label, points: f.points, max: f.max, note: f.note })),
  };
};

const depthPoints = (n, strong, some) => (n >= strong ? 2 : n >= some ? 1 : 0);

const brainDepthFactor = (characters) => ({
  key: 'business_brain',
  label: 'Business information depth',
  points: depthPoints(characters, 1500, 500),
  max: 2,
  note: `${characters} characters of business knowledge were available${characters < 500 ? ' - thin; the more the AI knows about the business, the better the targeting and copy' : ''}.`,
});

const dnaFactor = (dna, noun) => ({
  key: 'creative_dna',
  label: 'Proven creative pattern',
  points: !dna ? 0 : dna.adsAnalyzed >= 30 ? 2 : 1,
  max: 2,
  note: !dna ? `No ${noun} yet, so creative choices are untested.` : `${noun} v${dna.version} from ${dna.adsAnalyzed} analyzed ads${dna.adsAnalyzed < 30 ? ' (a small sample)' : ''}.`,
});

const learningFactor = (selections) => {
  const list = Array.isArray(selections) ? selections : [];
  const firm = list.filter((s) => s.mode !== 'experiment').length;
  const tested = list.filter((s) => s.source === 'experiment' && s.mode !== 'experiment').length;
  return {
    key: 'learnings',
    label: 'Lessons from past campaigns',
    points: firm > 0 ? 2 : list.length > 0 ? 1 : 0,
    max: 2,
    note: list.length
      ? `${list.length} lesson${list.length === 1 ? '' : 's'} from earlier campaigns informed this one (${firm} to follow or avoid, ${list.length - firm} to test)${tested ? `; ${tested} of the firm ones were proven in controlled tests` : ''}.`
      : 'No lessons from earlier campaigns were available yet.',
  };
};

const explainedFactor = (reasoning, keys) => {
  const given = keys.filter((k) => reasoning[k]).length;
  return { key: 'explained', label: 'AI explained its choices', points: given === keys.length ? 1 : 0, max: 1, note: given === keys.length ? 'The AI gave a reason for every decision.' : `The AI gave ${given} of ${keys.length} reasons.` };
};

const dataEntry = (kind, label, detail) => ({ kind, label, detail: detail || null });

const brainEntry = (brain) => dataEntry('business_brain', `Business information v${brain.version}`, `${brain.characters} characters of business knowledge as of ${new Date(brain.createdAt).toISOString().slice(0, 10)}`);

const dnaEntry = (dna, name) => dna && dataEntry('creative_dna', `${name} v${dna.version}`, `from ${dna.adsAnalyzed} analyzed ads; winners: ${dna.winners.map((w) => `${w.dimension} = ${w.value}`).join(', ')}`);

const strategyEntry = (strategy) => strategy && dataEntry('strategy', `Marketing strategy v${strategy.version}`, `goal: "${String(strategy.goal || '').slice(0, 120)}"`);

// Each lesson that came from a controlled test is quoted, so the record shows exactly which proven result steered the campaign.
const learningEntry = (selections) => {
  if (!selections?.length) return null;
  const tests = selections.filter((x) => x.source === 'experiment' && x.mode !== 'experiment' && x.claim);
  const detail = `from this business's own learning ledger${tests.length ? `. Proven in controlled tests: ${tests.map((x) => `${String(x.mode === 'avoid' ? 'avoid: ' : '')}${x.claim}`).join(' | ').slice(0, 600)}` : ''}`;
  return dataEntry('learnings', `${selections.length} lesson${selections.length === 1 ? '' : 's'} from past campaigns`, detail);
};

module.exports = { clean, sanitizeReasoning, scoreConfidence, brainDepthFactor, dnaFactor, learningFactor, explainedFactor, dataEntry, brainEntry, dnaEntry, strategyEntry, learningEntry, MAX_WHY_LENGTH };
