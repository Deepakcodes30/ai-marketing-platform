// Wall-clock times in a named time zone (an IANA name such as "Asia/Kolkata"), worked out from the zone's own rules (daylight saving included), never from the time zone the server
// happens to run in. Built on Intl, so there is nothing to install and nothing to keep up to date by hand.
const cache = new Map();
const fmt = (tz) => {
  if (!cache.has(tz)) cache.set(tz, new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }));
  return cache.get(tz);
};

const isValidZone = (tz) => {
  if (typeof tz !== 'string' || !tz || tz.length > 64 || /\s/.test(tz)) return false;
  try { fmt(tz); return true; } catch { return false; }
};

// how far ahead of UTC the zone's clock is at a given instant, in minutes (Asia/Kolkata: 330)
const offsetMinutes = (utcMs, tz) => {
  const p = Object.fromEntries(fmt(tz).formatToParts(new Date(utcMs)).filter((x) => x.type !== 'literal').map((x) => [x.type, Number(x.value)]));
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return Math.round((asUtc - Math.floor(utcMs / 1000) * 1000) / 60000);
};

const parseDate = (d) => {
  if (d instanceof Date) return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(d || ''));
  if (!m) return null;
  const out = { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) };
  const back = new Date(Date.UTC(out.year, out.month - 1, out.day));
  return back.getUTCFullYear() === out.year && back.getUTCMonth() + 1 === out.month && back.getUTCDate() === out.day ? out : null;
};

// "2026-11-01" + 09:00 on the clock of Asia/Kolkata -> the real instant (a Date).
//   - a clock time that happens twice (the hour clocks go back) is taken the first time it happens;
//   - one that does not exist (the hour clocks jump forward) is moved on by the length of the jump, so 02:30 on such a day becomes 03:30 local.
const zonedToUtc = (date, hours, minutes, tz) => {
  if (!isValidZone(tz)) throw new Error(`Not a time zone: ${tz}`);
  const d = parseDate(date); if (!d) throw new Error(`Not a calendar date: ${date}`);
  const naive = Date.UTC(d.year, d.month - 1, d.day, hours, minutes, 0);
  const before = offsetMinutes(naive - 14 * 3600000, tz); const after = offsetMinutes(naive + 14 * 3600000, tz);
  const cands = [...new Set([before, after])].map((o) => naive - o * 60000);
  const valid = cands.filter((c) => offsetMinutes(c, tz) === (naive - c) / 60000);
  if (valid.length) return new Date(Math.min(...valid));
  return new Date(naive - before * 60000); // in the gap: the clock before the jump, which lands on the same time after it
};

// the zone's wall-clock date and time of an instant, as "YYYY-MM-DD HH:mm"
const formatInZone = (when, tz) => {
  const p = Object.fromEntries(fmt(tz).formatToParts(new Date(when)).filter((x) => x.type !== 'literal').map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`;
};

module.exports = { isValidZone, zonedToUtc, offsetMinutes, formatInZone, parseDate };
