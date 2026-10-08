// Anti-generic assessment: rule-based detection + repetition against recent posts + (optionally) the judge model's own "sounds generic" opinion, as one result
// the Quality Judge can act on. "This sounds like generic AI marketing copy." is what the person sees; the findings say exactly which phrases caused it.
const { detect, scoreOf, isGeneric, clip } = require('./detect');
const { findRepetition } = require('./repetition');

const MESSAGE = 'This sounds like generic AI marketing copy.';
const MAX_FINDINGS = 8;
const MAX_NOTES = 5;

const assess = ({ subject, grounding = '', recent = null, allow = [], model = null }) => {
  const findings = [...detect(subject, { grounding, allow }), ...(recent ? findRepetition(subject, recent) : [])];
  findings.sort((a, b) => b.weight - a.weight);
  const modelScore = model && Number.isFinite(Number(model.score)) ? Math.min(10, Math.max(0, Number(model.score))) : null;
  const score = scoreOf(findings);
  const generic = isGeneric(findings, modelScore);
  const notes = findings.slice(0, MAX_NOTES).map((f) => `Anti-generic (${f.where}): "${f.phrase}" - ${f.note}.`);
  if (generic && modelScore !== null && modelScore >= 7) notes.push(`Anti-generic: the editor found this could be about any business${model.reason ? ` (${clip(model.reason).slice(0, 120)})` : ''}; name this business's own product, customer or detail.`);
  return {
    generic, score, modelScore, message: generic ? MESSAGE : null,
    findings: findings.slice(0, MAX_FINDINGS).map(({ code, category, severity, phrase, where }) => ({ code, category, severity, phrase, where })),
    notes: generic ? notes : [],
    // the opening line is the thing most worth rewriting when it is what gave the copy away
    hookIssue: generic && findings.some((f) => f.where === 'hook'),
  };
};

module.exports = { assess, MESSAGE, MAX_NOTES };
