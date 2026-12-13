// Whether a failed call to a platform leaves it unclear if the platform did the thing. An answer from the platform that refuses (a 4xx) is a definite "no". No answer at all (timeout,
// dropped connection) or a server error (5xx) could be a lost "yes", so for the call that makes a post public these are treated as unknown, never as a plain failure to retry.
const isOutcomeUnknown = (err) => !err || !err.response || err.response.status >= 500;

const SINCE_SLACK_MS = 5 * 60 * 1000;
// A post the platform shows as created at or after (the attempt - a little clock slack) whose text matches ours (or any, when ours has none).
const looksLikeOurs = (item, text, attemptAt) => {
  const created = new Date(item.created).getTime();
  if (!Number.isFinite(created) || created < new Date(attemptAt).getTime() - SINCE_SLACK_MS) return false;
  const want = (text || '').trim();
  return !want || (item.text || '').trim() === want;
};

module.exports = { isOutcomeUnknown, looksLikeOurs };
