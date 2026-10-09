// Pure helpers for the Learning Loop: what "assess my campaigns" and "update learnings" actually did, platform by platform and source by source.
// The assessment endpoint answers 200 even when individual campaigns could not be judged (each result then carries an `error`), and Google and Meta are
// separate requests, so "the request worked" says little. These turn the raw answers into outcomes a person can read, without ever hiding a success because
// something else failed, or a failure because something else succeeded.

const PLATFORM_LABEL = { google: 'Google', meta: 'Meta' };
const DECIDED = ['BETTER', 'WORSE', 'SIMILAR'];
const errorMessage = (e) => (e && e.data && e.data.message) || (e && e.message) || 'it could not be reached';
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// One platform's result: `result` is what the request returned ({ data } or { error }).
export function platformOutcome(platform, result) {
  const label = PLATFORM_LABEL[platform] || platform;
  if (result && result.error) {
    return { platform, label, state: 'failed', assessed: 0, failed: 0, decided: 0, errors: [], message: `${label} could not be assessed: ${errorMessage(result.error)}` };
  }
  const items = (result && result.data && Array.isArray(result.data.assessed)) ? result.data.assessed : [];
  const failedItems = items.filter((i) => i && i.error);
  const okItems = items.filter((i) => i && !i.error);
  const decided = okItems.filter((i) => DECIDED.includes(i.verdict)).length;
  const unsettled = okItems.filter((i) => i.provenanceUnresolved).length;
  const errors = failedItems.map((i) => ({ draftId: i.draftId, message: i.error }));
  let state;
  let message;
  if (items.length === 0) {
    state = 'none'; message = `${label}: no launched campaigns to assess yet.`;
  } else if (failedItems.length === 0) {
    state = 'succeeded'; message = `${label}: ${plural(okItems.length, 'campaign', 'campaigns')} assessed${decided ? `, ${decided} with a decided result` : ''}.`;
  } else if (okItems.length === 0) {
    state = 'failed'; message = `${label}: none of ${plural(items.length, 'campaign', 'campaigns')} could be assessed (${failedItems[0].error}).`;
  } else {
    state = 'partial'; message = `${label}: ${okItems.length} of ${items.length} campaigns assessed; ${failedItems.length} could not be (${failedItems[0].error}).`;
  }
  if (unsettled > 0 && state !== 'failed') message += ` ${plural(unsettled, 'campaign is', 'campaigns are')} waiting for the record of what ${unsettled === 1 ? 'it was' : 'they were'} given to be saved.`;
  return { platform, label, state, assessed: okItems.length, failed: failedItems.length, decided, unsettled, errors, message };
}

// Both platforms together. Failed = nothing succeeded and something failed; partial = something succeeded AND something went wrong; none = nothing to do anywhere.
export function overallAssessment(outcomes) {
  const list = Object.values(outcomes);
  const succeeded = list.some((o) => o.state === 'succeeded');
  const trouble = list.filter((o) => o.state === 'failed' || o.state === 'partial');
  let state;
  if (!succeeded && trouble.length === 0) state = 'none';
  else if (!succeeded && !list.some((o) => o.state === 'partial')) state = 'failed';
  else if (trouble.length > 0) state = 'partial';
  else state = 'succeeded';
  const problems = trouble.map((o) => o.message);
  return { state, message: state === 'succeeded' || state === 'none' ? list.map((o) => o.message).join(' ') : problems.join(' ') };
}

// The sources of a ledger refresh, from the explicit `outcomes` the server sends. Older servers sent only text per source, so that is understood too.
const SOURCE_LABEL = { google_dna: 'Google ad copy', google_asset_pattern: 'Google headline patterns', google_search_word: 'Google search words', meta_dna: 'Meta ads', organic_dna: 'Your own posts' };
export function refreshOutcomes(report) {
  if (!report) return [];
  const raw = report.outcomes || Object.fromEntries(Object.entries(report.sources || {}).map(([k, v]) => [k, /^unavailable/.test(String(v)) ? { status: 'unavailable', note: String(v).replace(/^unavailable:\s*/, '') } : String(v) === 'ok' ? { status: 'success', note: null } : { status: 'insufficient_data', note: String(v) }]));
  return Object.entries(raw).map(([key, o]) => ({ key, label: SOURCE_LABEL[key] || key.replace(/_/g, ' '), status: o.status, note: o.note || null }));
}
export const unavailableSources = (report) => refreshOutcomes(report).filter((o) => o.status === 'unavailable');
