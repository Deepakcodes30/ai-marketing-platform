// Resolves the conversion event a Leads or Sales campaign will optimise toward, and PROVES it is firing on the Pixel. Fails closed:
// if Meta cannot be asked, or the event has never fired, approval is blocked before anything is written to Meta. LEAD, SCHEDULE, CONTACT and
// COMPLETE_REGISTRATION are not interchangeable, and a campaign optimised toward an event that never happens can be created fine and then perform badly.
const { logHttpError } = require('../utils/httpErrorLog.util');
const AppError = require('../errors/AppError');

// What Meta said, in words the person can act on, without echoing its free text (which can carry names and ids): only the HTTP status and Meta's own numeric
// error code are used. 190 is an expired or revoked login; 10, 200 and 283 are missing permissions; 100 is "Meta would not answer that question for this Pixel".
const codeOf = (err) => {
  const status = err && err.response && err.response.status;
  const body = err && err.response && err.response.data && err.response.data.error;
  return `HTTP ${status || '?'}${body && Number.isInteger(body.code) ? `, error code ${body.code}` : ''}`;
};
const metaFailureHint = (err) => {
  const first = err && err.firstAttempt ? ` (Both ways of asking failed: the last-fired lookup said ${codeOf(err.firstAttempt)}.)` : '';
  return `${metaFailureHintOne(err)}${first}`;
};
const metaFailureHintOne = (err) => {
  const status = err && err.response && err.response.status;
  const body = err && err.response && err.response.data && err.response.data.error;
  const code = body && Number.isInteger(body.code) ? body.code : null;
  const sub = body && Number.isInteger(body.error_subcode) ? body.error_subcode : null;
  if (!status && code === null) return 'Meta did not answer (a network problem or timeout). Try again in a minute.';
  const said = `Meta said: HTTP ${status || '?'}${code !== null ? `, error code ${code}` : ''}${sub !== null ? `, subcode ${sub}` : ''}.`;
  if (code === 190) return `${said} Your Meta login has expired or was revoked: reconnect Meta Ads, then approve again.`;
  if ([10, 200, 283].includes(code) || status === 403) return `${said} The connected Meta user cannot read this Pixel: choose a Pixel that this login can access under Meta Ads settings, or reconnect Meta Ads and allow access to it.`;
  if (code === 100 || status === 400) return `${said} Meta would not report on this Pixel: check that it is the right Pixel under Meta Ads settings, and that the connected user has access to it.`;
  return `${said} Try again in a minute; if it keeps failing, reconnect Meta Ads.`;
};

// check(pixelId, accessToken, eventName) -> Promise<boolean>; injected so this stays testable and platform-free.
const resolveConversionEvent = async ({ objective, defaultEvent, recommended, pixelId, accessToken, check }) => {
  const candidates = [];
  const wanted = objective === 'OUTCOME_LEADS' && recommended ? recommended : defaultEvent;
  candidates.push(wanted);
  if (wanted !== defaultEvent && objective === 'OUTCOME_LEADS') candidates.push(defaultEvent); // the known fallback, but only if it has really fired
  const tried = [];
  for (const eventType of candidates) {
    let fired;
    try {
      fired = await check(pixelId, accessToken, eventType);
    } catch (err) {
      logHttpError(`[conversionEvent] could not verify "${eventType}" on pixel ${pixelId}:`, err);
      throw new AppError(
        `Could not verify the conversion event "${eventType}" on your Meta Pixel, so approval is blocked. Optimising toward an event that does not fire can waste the whole budget. Nothing was created on Meta. ${metaFailureHint(err)}`,
        503,
        'CONVERSION_EVENT_UNVERIFIED'
      );
    }
    tried.push(eventType);
    if (fired) return { eventType, fellBack: eventType !== wanted, requested: wanted };
  }
  throw new AppError(
    `The conversion event ${tried.map((t) => `"${t}"`).join(' and ')} has not been seen firing on your Meta Pixel (Meta reports the last 7 days), so this campaign would have nothing to optimise toward. Add the event tracking to your website (or choose a different goal), then approve again. Nothing was created on Meta.`,
    400,
    'CONVERSION_EVENT_NOT_FIRING'
  );
};

module.exports = { resolveConversionEvent };
