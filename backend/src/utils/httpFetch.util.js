const axios = require('axios');
const env = require('../config/env');
const { assertPublicHttpUrl, pinnedLookup } = require('./ssrfGuard.util');

const FETCH_TIMEOUT_MS = 8000;
const MAX_HTML_SIZE = 2 * 1024 * 1024; // 2MB per page
const MAX_REDIRECTS = 5;

// Fetches a URL with the same safety guarantees everywhere it's used: only
// http/https, every hop validated BEFORE it's followed (not after - a
// redirect to an internal/metadata address must never actually be requested
// in the first place), the connection pinned to the address that was
// validated (no second DNS answer), size/time capped. Returns the response
// body, or null on any failure (404, timeout, blocked) rather than throwing -
// callers treat "not available" as a normal, expected outcome.
//
// trustedPrefixes: URLs that begin with one of these (compared after the URL
// is normalised, so "/uploads/../x" cannot sneak through) skip the address
// check on the FIRST request only - for the app's own storage, which is
// "localhost" on a development machine. A redirect away from it is checked
// like any other address.
const guardedGet = async (url, { maxBytes, responseType = 'text', timeoutMs = FETCH_TIMEOUT_MS, trustedPrefixes = [] } = {}) => {
  try {
    let currentUrl = url;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const trusted = hop === 0 && trustedPrefixes.some((p) => new URL(currentUrl).href.startsWith(p));
      if (!trusted) await assertPublicHttpUrl(currentUrl);

      const response = await axios.get(currentUrl, {
        timeout: timeoutMs,
        maxContentLength: maxBytes,
        maxBodyLength: maxBytes,
        maxRedirects: 0, // every hop is validated and followed manually below, never by axios itself
        responseType,
        ...(trusted ? {} : { lookup: pinnedLookup }),
        headers: { 'User-Agent': 'AIMarketingPlatform-WebsiteImporter/1.0' },
        validateStatus: (status) => status < 400 || (status >= 300 && status < 400),
      });

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.location;
        if (!location) return null;
        // Location can be relative - resolve it against the current URL
        // before validating, exactly like a browser would.
        currentUrl = new URL(location, currentUrl).toString();
        continue;
      }

      return response.data;
    }
    return null; // too many redirects
  } catch {
    return null;
  }
};

// Text body (HTML, CSS).
const fetchGuarded = async (url, { maxBytes = MAX_HTML_SIZE } = {}) => {
  const data = await guardedGet(url, { maxBytes, responseType: 'text' });
  return typeof data === 'string' ? data : null;
};

const fetchHtml = (url) => fetchGuarded(url, { maxBytes: MAX_HTML_SIZE });

// A picture from a URL we were given (a post's image from Meta, or one of our
// own uploads). Returns a Buffer or null.
const fetchPublicImage = async (url, { maxBytes = 8 * 1024 * 1024, timeoutMs = 15000 } = {}) => {
  if (!url || typeof url !== 'string') return null;
  const data = await guardedGet(url, { maxBytes, timeoutMs, responseType: 'arraybuffer', trustedPrefixes: [`${String(env.appUrl).replace(/\/+$/, '')}/uploads/`] });
  if (!data) return null;
  const buf = Buffer.from(data);
  return buf.length > maxBytes ? null : buf;
};

module.exports = { fetchHtml, fetchGuarded, fetchPublicImage };
