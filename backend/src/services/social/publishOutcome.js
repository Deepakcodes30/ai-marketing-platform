// Whether a failed call to a platform leaves it unclear if the platform did the thing. An answer from the platform that refuses (a 4xx) is a definite "no". No answer at all (timeout,
// dropped connection) or a server error (5xx) could be a lost "yes", so for the call that makes a post public these are treated as unknown, never as a plain failure to retry.
const isOutcomeUnknown = (err) => !err || !err.response || err.response.status >= 500;

const SINCE_SLACK_MS = 5 * 60 * 1000;
const norm = (t) => String(t || '').replace(/\s+/g, ' ').trim();
// The earliest a post created for this attempt can appear (the attempt, less a little clock slack).
const windowStart = (attemptAt) => new Date(attemptAt).getTime() - SINCE_SLACK_MS;
// A post the platform shows as created inside the window whose text IS ours. A post with no text of its own cannot be recognised by its text, so nothing "looks like" it: a time alone
// proves nothing (any other post made in those minutes would match), and the caller must treat the outcome as unknown rather than guess.
const looksLikeOurs = (item, text, attemptAt) => {
  const created = new Date(item.created).getTime();
  if (!Number.isFinite(created) || created < windowStart(attemptAt)) return false;
  const want = norm(text);
  return !!want && norm(item.text) === want;
};
const hasRecognisableText = (text) => !!norm(text);

module.exports = { isOutcomeUnknown, looksLikeOurs, hasRecognisableText, windowStart };
