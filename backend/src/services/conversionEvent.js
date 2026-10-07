// Resolves the conversion event a Leads or Sales campaign will optimise toward, and PROVES it is firing on the Pixel. Fails closed:
// if Meta cannot be asked, or the event has never fired, approval is blocked before anything is written to Meta. LEAD, SCHEDULE, CONTACT and
// COMPLETE_REGISTRATION are not interchangeable, and a campaign optimised toward an event that never happens can be created fine and then perform badly.
const { logHttpError } = require('../utils/httpErrorLog.util');
const AppError = require('../errors/AppError');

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
        `Could not verify the conversion event "${eventType}" on your Meta Pixel, so approval is blocked. Optimising toward an event that does not fire can waste the whole budget. Nothing was created on Meta. Try again in a minute; if it keeps failing, reconnect Meta Ads.`,
        503,
        'CONVERSION_EVENT_UNVERIFIED'
      );
    }
    tried.push(eventType);
    if (fired) return { eventType, fellBack: eventType !== wanted, requested: wanted };
  }
  throw new AppError(
    `The conversion event ${tried.map((t) => `"${t}"`).join(' and ')} has never fired on your Meta Pixel, so this campaign would have nothing to optimise toward. Add the event tracking to your website (or choose a different goal), then approve again. Nothing was created on Meta.`,
    400,
    'CONVERSION_EVENT_NOT_FIRING'
  );
};

module.exports = { resolveConversionEvent };
