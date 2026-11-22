// A post's words (hook plus one caption per platform) through GENERATE -> JUDGE -> improve -> generate again.
// Improvement is two moves: a weak hook is rewritten, and the captions are regenerated around the (possibly new) hook with the editor's notes.
// Two kinds of check run on every draft: the model judge (an editorial opinion) and the claim guard (a deterministic check that every price, discount,
// guarantee, deadline, award, statistic, testimonial and delivery promise is backed by the business's own facts).
const env = require('../../config/env');
const ai = require('../ai');
const { generateCaptions } = require('../captionGeneration.service');
const { buildPack } = require('../contextPack.service');
const { judgeContent } = require('./contentJudge');
const { rewriteHook } = require('./improve');
const { improvementNotes } = require('./score');
const { runQualityLoop } = require('./loop');
const { checkClaims, claimNotes } = require('./claims');
const { loadRecent } = require('../antiGeneric/recent');

const HOOK_WEAK_BELOW = 7;

// draft: { hookText, captions }. Returns { draft, sheet, history, judged, reason, claims }.
//   pack: the task context pack (built here from the entry when not given), so the judge reads the same facts the writer did
//   lockHook: the person chose this opening line themselves, so it is never rewritten (only the captions around it are improved)
// With the judge off or unavailable the draft is returned as it is, still claim-checked, and `judged` is false so it can be shown as unjudged.
const judgeAndImprovePost = async ({ organizationId, userId, entry, platforms, draft, memoryText, memory, pack: givenPack, lockHook = false }) => {
  const pack = givenPack || await buildPack({ organizationId, task: 'social_post', request: { topic: entry.topic, pillarName: entry.pillar || entry.pillarName, cta: entry.cta } });
  const facts = pack.text;
  const claimFacts = pack.facts;
  const withClaims = (d) => checkClaims(d, claimFacts);

  if (!env.quality.enabled) return { draft, sheet: null, history: [], judged: false, reason: 'disabled', claims: withClaims(draft) };

  const recent = env.quality.antiGeneric ? await loadRecent(organizationId) : null;
  const brandVoice = pack.brandVoice || null;

  const judge = async (d) => {
    const result = await judgeContent({
      ai,
      subject: { kind: 'post', topic: entry.topic, concept: entry.contentConcept, hook: d.hookText, cta: entry.cta, captions: d.captions },
      facts, brandVoice, recent, memory,
    });
    if (result && result.status === 'ok' && result.sheet) {
      const claims = withClaims(d);
      result.sheet.claims = claims;
      if (claims.blocked.length) result.sheet.passed = false; // the editorial score cannot pass copy that promises something untrue
    }
    return result;
  };

  const regenerate = (d, hookText, notes) => generateCaptions(organizationId, userId, { topic: entry.topic, pillarName: entry.pillar || entry.pillarName, hookText, platforms, feedback: notes, memoryText, pack });

  const improve = async (d, sheet) => {
    const notes = improvementNotes(sheet);
    if (!notes.length) return null;
    let hookText = d.hookText;
    const weakHook = sheet.metrics.hook_strength && sheet.metrics.hook_strength.score < HOOK_WEAK_BELOW;
    if (!lockHook && (weakHook || (sheet.generic && sheet.generic.hookIssue) || (sheet.repetition && sheet.repetition.hookIssue))) {
      const hookNotes = notes.filter((n) => /^Hook strength/.test(n) || /^Anti-generic \(hook\)/.test(n) || /\bopens the same way\b/.test(n));
      const rewritten = await rewriteHook({ ai, topic: entry.topic, concept: entry.contentConcept, hook: d.hookText, notes: hookNotes.length ? hookNotes : notes, facts, memoryText });
      if (rewritten) hookText = rewritten;
    }
    const captions = await regenerate(d, hookText, notes);
    return { hookText, captions };
  };

  const result = await runQualityLoop({ draft, judge, improve, maxRounds: env.quality.maxImproveRounds });
  let final = { ...result, claims: withClaims(result.draft) };

  // The judge could not run, but an unsupported promise is still worth one repair attempt: it needs no judge to find it.
  if (!final.judged && final.claims.blocked.length && env.quality.maxImproveRounds > 0) {
    try {
      const notes = claimNotes(final.claims);
      const captions = await regenerate(final.draft, final.draft.hookText, notes);
      const repaired = { hookText: final.draft.hookText, captions };
      const claims = withClaims(repaired);
      if (claims.blocked.length < final.claims.blocked.length) final = { ...final, draft: repaired, claims };
    } catch (err) { /* the original draft stays, still marked */ }
  }
  return final;
};

module.exports = { judgeAndImprovePost, HOOK_WEAK_BELOW };
