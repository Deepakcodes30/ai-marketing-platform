// A post's words (hook plus one caption per platform) through GENERATE -> JUDGE -> improve -> generate again.
// Improvement is two moves: a weak hook is rewritten, and the captions are regenerated around the (possibly new) hook with the editor's notes.
const env = require('../../config/env');
const ai = require('../ai');
const { generateCaptions } = require('../captionGeneration.service');
const { buildContext, formatContextAsText } = require('../businessBrain.service');
const { judgeContent } = require('./contentJudge');
const { rewriteHook } = require('./improve');
const { improvementNotes } = require('./score');
const { runQualityLoop } = require('./loop');
const { loadRecent } = require('../antiGeneric/recent');

const HOOK_WEAK_BELOW = 7;

// draft: { hookText, captions }. Returns { draft, sheet, history, judged }. With the judge off, the draft is returned as it is.
const judgeAndImprovePost = async ({ organizationId, userId, entry, platforms, draft, memoryText, memory }) => {
  if (!env.quality.enabled) return { draft, sheet: null, history: [], judged: false, reason: 'disabled' };
  const context = await buildContext(organizationId);
  const facts = formatContextAsText(context);
  const recent = env.quality.antiGeneric ? await loadRecent(organizationId) : null;

  const judge = (d) => judgeContent({
    ai,
    subject: { kind: 'post', topic: entry.topic, concept: entry.contentConcept, hook: d.hookText, cta: entry.cta, captions: d.captions },
    facts, brandVoice: context.brandVoice, recent, memory,
  });

  const improve = async (d, sheet) => {
    const notes = improvementNotes(sheet);
    if (!notes.length) return null;
    let hookText = d.hookText;
    const weakHook = sheet.metrics.hook_strength && sheet.metrics.hook_strength.score < HOOK_WEAK_BELOW;
    if (weakHook || (sheet.generic && sheet.generic.hookIssue) || (sheet.repetition && sheet.repetition.hookIssue)) {
      const hookNotes = notes.filter((n) => /^Hook strength/.test(n) || /^Anti-generic \(hook\)/.test(n) || /\bopens the same way\b/.test(n));
      const rewritten = await rewriteHook({ ai, topic: entry.topic, concept: entry.contentConcept, hook: d.hookText, notes: hookNotes.length ? hookNotes : notes, facts, memoryText });
      if (rewritten) hookText = rewritten;
    }
    const captions = await generateCaptions(organizationId, userId, { topic: entry.topic, pillarName: entry.pillar || entry.pillarName, hookText, platforms, feedback: notes, memoryText });
    return { hookText, captions };
  };

  return runQualityLoop({ draft, judge, improve, maxRounds: env.quality.maxImproveRounds });
};

module.exports = { judgeAndImprovePost, HOOK_WEAK_BELOW };
