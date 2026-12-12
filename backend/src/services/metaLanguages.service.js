// Language targeting for Meta ads. A person (or the AI) names a language; Meta's own search turns the name into the locale ids its targeting needs (type=adlocale).
// Only languages from the list below can be asked for, so an invented or misspelt name never reaches Meta, and a name that Meta cannot match is refused rather than dropped:
// silently dropping a language would show the ads to a wider audience than the person chose.
const axios = require('axios');
const env = require('../config/env');
const AppError = require('../errors/AppError');
const { logHttpError } = require('../utils/httpErrorLog.util');

const MARKETING_BASE = `https://graph.facebook.com/${env.meta.marketingApiVersion}`;
const LANGUAGE_NAMES = ['English', 'Hindi', 'Spanish', 'French', 'German', 'Portuguese', 'Italian', 'Arabic', 'Bengali', 'Tamil', 'Telugu', 'Marathi', 'Gujarati', 'Urdu', 'Dutch', 'Turkish', 'Indonesian', 'Japanese', 'Korean', 'Chinese'];
const MAX_LANGUAGES = 5;

const canonical = (name) => LANGUAGE_NAMES.find((l) => l.toLowerCase() === String(name || '').trim().toLowerCase()) || null;

// Any list of names -> the ones on the list, once each, at most MAX_LANGUAGES.
const cleanNames = (names) => {
  const seen = new Set();
  (Array.isArray(names) ? names : []).forEach((n) => { const c = canonical(n); if (c) seen.add(c); });
  return [...seen].slice(0, MAX_LANGUAGES);
};

const cache = new Map(); // language names and their Meta ids do not change
const clearCache = () => cache.clear();

// One language -> { name, ids }. A Meta locale named exactly like it, or like "Name (Region)" (English -> English (US), English (UK)). Throws when Meta has none.
const lookupOne = async (name, accessToken) => {
  if (cache.has(name)) return cache.get(name);
  let rows;
  try {
    const response = await axios.get(`${MARKETING_BASE}/search`, { params: { type: 'adlocale', q: name, limit: 25, access_token: accessToken } });
    rows = response.data.data || [];
  } catch (err) {
    logHttpError(`[metaLanguages] locale search failed for "${name}":`, err);
    throw new AppError(`Could not look up "${name}" on Meta just now. Try again in a moment.`, 502, 'META_LOOKUP_FAILED');
  }
  const lower = name.toLowerCase();
  const exact = rows.filter((r) => String(r.name || '').toLowerCase() === lower);
  const matches = exact.length ? exact : rows.filter((r) => String(r.name || '').toLowerCase().startsWith(`${lower} (`));
  const ids = [...new Set(matches.map((r) => Number(r.key)).filter((n) => Number.isFinite(n)))];
  if (!ids.length) throw new AppError(`Meta has no language called "${name}" to target.`, 400, 'VALIDATION_ERROR');
  const found = { name, ids };
  cache.set(name, found);
  return found;
};

// names (already clean) -> [{ name, ids }]
const resolve = async (names, accessToken) => {
  const out = [];
  for (const name of cleanNames(names)) out.push(await lookupOne(name, accessToken));
  return out;
};

const localeIds = (languages) => [...new Set((Array.isArray(languages) ? languages : []).flatMap((l) => (Array.isArray(l.ids) ? l.ids : [])))];

module.exports = { LANGUAGE_NAMES, MAX_LANGUAGES, cleanNames, resolve, localeIds, clearCache };
