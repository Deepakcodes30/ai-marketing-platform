// Google Ads API v25 no longer has Campaign.start_date / end_date. A campaign's dates are start_date_time / end_date_time: text "yyyy-MM-dd HH:mm:ss" in the CUSTOMER's
// time zone (Google: set 00:00:00 for a day-granular start and 23:59:59 for a day-granular end).

// Today's calendar date (yyyy-mm-dd) in the given IANA time zone; UTC when the zone is unknown or not valid. "Today in UTC" can be yesterday for the customer, and Google refuses a start in the past.
const todayInTimeZone = (timeZone, now = Date.now()) => {
  try {
    if (timeZone) {
      const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(now));
      const p = Object.fromEntries(parts.map((x) => [x.type, x.value]));
      return `${p.year}-${p.month}-${p.day}`;
    }
  } catch { /* unknown zone: fall back to UTC */ }
  return new Date(now).toISOString().slice(0, 10);
};

const startDateTime = (dateOnly) => `${dateOnly} 00:00:00`;
const endDateTime = (dateOnly) => `${dateOnly} 23:59:59`;

// The campaign's start: tomorrow at 00:00:00 in the customer's time zone. Google requires a start time of exactly 00:00:00, and today's midnight is already past.
// The campaign is created PAUSED. Needs a valid IANA zone: guessing one (UTC) can put the start in the past.
const startNowInTimeZone = (timeZone, now = Date.now()) => {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(now));
  const p = Object.fromEntries(parts.map((x) => [x.type, x.value]));
  const tomorrow = new Date(Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day) + 1)).toISOString().slice(0, 10);
  return startDateTime(tomorrow);
};
const isValidTimeZone = (timeZone) => { try { if (!timeZone) return false; new Intl.DateTimeFormat('en-CA', { timeZone }); return true; } catch { return false; } };

module.exports = { todayInTimeZone, startDateTime, endDateTime, startNowInTimeZone, isValidTimeZone };
