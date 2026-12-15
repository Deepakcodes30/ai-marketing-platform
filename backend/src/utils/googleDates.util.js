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

// The campaign's start: a few minutes from now, as "yyyy-MM-dd HH:mm:ss" in the customer's time zone. Google refuses a start in the past, and "today at 00:00:00" IS in the past for most of the day.
// The campaign is created PAUSED, so a start a few minutes ahead changes nothing for the person. Needs a valid IANA zone: guessing one (UTC) is exactly what put the start in the past.
const startNowInTimeZone = (timeZone, now = Date.now(), bufferMinutes = 10) => {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(now + bufferMinutes * 60 * 1000));
  const p = Object.fromEntries(parts.map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}:${p.second}`;
};
const isValidTimeZone = (timeZone) => { try { if (!timeZone) return false; new Intl.DateTimeFormat('en-CA', { timeZone }); return true; } catch { return false; } };

module.exports = { todayInTimeZone, startDateTime, endDateTime, startNowInTimeZone, isValidTimeZone };
