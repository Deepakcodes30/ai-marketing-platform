// Phase 5 on the page: the "plan is out of date" choice and the pre-approval scorecard, as plain data and functions so every rule can be tested.
// The server decides everything (src/services/planFreshness.service.js, campaignScorecard.service.js). This file turns its answers into words, tones and which buttons make sense.

// -- a saved plan that no longer matches ---------------------------------------------------------------------------------------------------------------------------
// -> null, or { planId, changes: [{ field, label, was, now }] } when an API error is the "this plan is out of date" stop (HTTP 409, code PLAN_OUT_OF_DATE).
export const outOfDate = (error) => {
  const data = error && error.data;
  if (!data || data.code !== 'PLAN_OUT_OF_DATE') return null;
  const d = data.details || {};
  return { planId: d.planId ?? null, changes: Array.isArray(d.changes) ? d.changes : [], message: data.message || '' };
};

// "was -> now" for one change, or '' when the server gave no values.
export const changeLine = (c) => (c && c.was != null && c.now != null ? `${c.was} → ${c.now}` : '');

// What was sent when the person chose "use it as background anyway": the same request, with the flag.
export const withReuse = (request) => ({ ...request, reuseOutdatedPlan: true });
// What "make a new plan" does: the build is started again without the old plan (the person then plans again from the planner).
export const withoutPlan = (request) => { const { campaignPlanId, reuseOutdatedPlan, ...rest } = request; return rest; };

// -- the scorecard -------------------------------------------------------------------------------------------------------------------------------------------------
export const VERDICTS = {
  ready: { label: 'Ready to approve', tone: 'ready', blurb: 'Nothing was found that should stop this campaign.' },
  ready_with_warnings: { label: 'Ready, with things to look at', tone: 'warn', blurb: 'You can approve it. These are worth a look first.' },
  blocked: { label: 'Fix before approving', tone: 'blocked', blurb: 'Approval is switched off until the items below are fixed.' },
};
export const verdictInfo = (scorecard) => (scorecard && VERDICTS[scorecard.verdict]) || null;

// Approval is possible unless the server said blocked. With no scorecard yet (loading, or the request failed) the button is not held back: the server checks again at approval anyway.
export const canApprove = (scorecard) => !(scorecard && scorecard.verdict === 'blocked');

export const LEVEL = {
  block: { label: 'Fix', tone: 'blocked' },
  warn: { label: 'Look at', tone: 'warn' },
  pass: { label: 'Checked', tone: 'ready' },
  info: { label: 'Not checked', tone: 'off' },
};
export const levelInfo = (level) => LEVEL[level] || LEVEL.info;
const ORDER = { block: 0, warn: 1, info: 2, pass: 3 };

// Items that need a person first (blockers, then warnings), each with its fix.
export const needsAttention = (scorecard) => (scorecard?.items || []).filter((i) => i.level === 'block' || i.level === 'warn').sort((a, b) => ORDER[a.level] - ORDER[b.level]);
export const blockers = (scorecard) => (scorecard?.items || []).filter((i) => i.level === 'block');

// The checks grouped by area, worst area first; within an area worst item first.
export const byArea = (scorecard) => (scorecard?.areas || [])
  .map((a) => ({ ...a, items: (scorecard.items || []).filter((i) => i.area === a.key).sort((x, y) => ORDER[x.level] - ORDER[y.level]) }))
  .sort((a, b) => ORDER[a.level] - ORDER[b.level]);

// "2 to fix · 3 to look at · 11 checked" - zero counts left out.
export const countsLine = (scorecard) => {
  const c = scorecard?.counts || {};
  return [[c.block, 'to fix'], [c.warn, 'to look at'], [c.pass, 'checked'], [c.info, 'not checked']].filter(([n]) => n > 0).map(([n, w]) => `${n} ${w}`).join(' · ');
};

// -- the optional AI review ----------------------------------------------------------------------------------------------------------------------------------------
export const AI_REVIEW_CREDITS = 2;
// An AI review describes the draft as it was when it ran; after the draft changed, it is shown as out of date.
export const aiReviewStale = (review, draft) => !!(review && draft && review.draftUpdatedAt && draft.updatedAt && new Date(draft.updatedAt).getTime() > new Date(review.draftUpdatedAt).getTime() + 1000);
export const concerns = (review) => (review?.areas || []).filter((a) => a.verdict === 'concern');
export const aiReviewSummary = (review) => {
  if (!review) return '';
  const n = concerns(review).length;
  return n === 0 ? 'The reviewer found no concerns.' : `The reviewer raised ${n} concern${n === 1 ? '' : 's'}.`;
};

// -- how a plan was used in a draft (for the "Built from" line) -----------------------------------------------------------------------------------------------------
// -> { tone, text } or null.
export const planUseNote = (draft) => {
  const f = draft?.planFreshness;
  const adh = draft?.planAdherence;
  if (!f && !adh) return null;
  if (f?.reusedAsHistory || adh?.asHistory) return { tone: 'warn', text: 'Built using an out-of-date plan as background only. Its objective and structure were not enforced.' };
  if (adh?.objective && adh.objective.kept === false) return { tone: 'warn', text: `The plan asked for ${label(adh.objective.planned)}, but this campaign uses ${label(adh.objective.final)}${adh.objective.reason ? `: ${adh.objective.reason}` : ''}` };
  if (f?.status === 'unverified') return { tone: 'off', text: 'Built from a saved plan made before plans recorded their versions, so it could not be checked against your current business knowledge.' };
  if (f?.status === 'current') return { tone: 'ready', text: 'Built from a saved plan that matches this goal, budget, account and business knowledge.' };
  return null;
};
const label = (objective) => String(objective || '').replace('OUTCOME_', '').toLowerCase();
