// "Does this link load?" Asked before ads are made, because a mistyped address or a deleted page is only found out later, when Meta or Google reviews the ad and rejects it.
// Each distinct address is opened once (a visitor's GET, every redirect checked, nothing kept) and the answer is boiled down to a verdict the campaign review can word:
//
//   ok            the page opens
//   moved         it opens, but only after being sent to another site, or from a deep page to the home page (often a removed page)
//   missing       404 / 410: the page is gone
//   error         the site answers with a server error (5xx)
//   no_site       the address does not exist (no such website name)
//   not_public    the address points at something that is not a public website
//   slow          no answer in time
//   unsure        the site refused our visit (403, 401, 429, a bot wall) or the network failed: it may well work for a person, so nothing is claimed
//
// Only "unsure" is never a warning. Checking never blocks approval: our visit can be wrong (a site that blocks servers), a person's browser is the real test.
const httpFetch = require('../utils/httpFetch.util');
const { sameSite } = require('../utils/siteMatch.util');

const CACHE_MS = 10 * 60 * 1000;
const MAX_URLS = 12;
const CONCURRENCY = 4;
const MAX_CACHED = 500;
const cache = new Map();
const clearCache = () => cache.clear();

// Tests never reach out to the internet: the check is off unless a test installs its own stand-in for the visit.
let probe = process.env.NODE_ENV === 'test' ? null : httpFetch.probeUrl;
const useProbe = (fn) => { probe = fn || (process.env.NODE_ENV === 'test' ? null : httpFetch.probeUrl); clearCache(); };

const isHome = (u) => { try { const p = new URL(u); return (p.pathname === '/' || p.pathname === '') && !p.search; } catch { return false; } };
const isDeep = (u) => { try { const p = new URL(u); return p.pathname.replace(/\/+$/, '').length > 1; } catch { return false; } };

// result of one visit -> { verdict, status?, to? }
const judge = (url, r) => {
  if (!r) return { verdict: 'unsure' };
  if (r.error === 'dns') return { verdict: 'no_site' };
  if (r.error === 'blocked') return { verdict: 'not_public' };
  if (r.error === 'timeout') return { verdict: 'slow' };
  if (r.error) return { verdict: 'unsure' };
  const s = r.status;
  if (s === 404 || s === 410) return { verdict: 'missing', status: s };
  if (s >= 500) return { verdict: 'error', status: s };
  if (s >= 400) return { verdict: 'unsure', status: s }; // 401 / 403 / 429 ...: a wall for visitors that are not browsers
  if (r.finalUrl && !sameSite(url, r.finalUrl)) return { verdict: 'moved', status: s, to: r.finalUrl, reason: 'site' };
  if (r.finalUrl && isDeep(url) && isHome(r.finalUrl)) return { verdict: 'moved', status: s, to: r.finalUrl, reason: 'home' };
  return { verdict: 'ok', status: s };
};

const visit = async (url) => {
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.value;
  let value;
  try { value = judge(url, await probe(url)); } catch { value = { verdict: 'unsure' }; }
  if (value.verdict !== 'slow' && value.verdict !== 'unsure') {
    if (cache.size >= MAX_CACHED) cache.delete(cache.keys().next().value); // oldest first: the addresses come from users, so the memory it can use is bounded
    cache.set(url, { value, at: Date.now() });
  }
  return value;
};

// urls -> { checked:true, results:{ [url]: verdict } } | { checked:false } when checking is off.
const check = async (urls) => {
  if (!probe) return { checked: false };
  const list = [...new Set((urls || []).filter((u) => typeof u === 'string' && /^https?:\/\//i.test(u)))].slice(0, MAX_URLS);
  const results = {};
  let next = 0;
  const worker = async () => { while (next < list.length) { const u = list[next++]; results[u] = await visit(u); } };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, list.length) }, worker));
  return { checked: true, results };
};

module.exports = { check, judge, useProbe, clearCache, MAX_URLS };
