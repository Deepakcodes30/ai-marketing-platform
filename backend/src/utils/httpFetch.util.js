const axios = require('axios');
const { assertPublicHttpUrl } = require('./ssrfGuard.util');

const FETCH_TIMEOUT_MS = 8000;
const MAX_HTML_SIZE = 2 * 1024 * 1024; // 2MB per page
const MAX_REDIRECTS = 5;

// Fetches a URL's raw HTML with the same safety guarantees everywhere it's
// used: only http/https, every hop validated BEFORE it's followed (not
// after - a redirect to an internal/metadata address must never actually
// be requested in the first place), size/time capped. Returns null on any
// failure (404, timeout, blocked) rather than throwing - callers treat
// "page not available" as a normal, expected outcome.
const fetchHtml = async (url) => {
  try {
    let currentUrl = url;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      await assertPublicHttpUrl(currentUrl);

      const response = await axios.get(currentUrl, {
        timeout: FETCH_TIMEOUT_MS,
        maxContentLength: MAX_HTML_SIZE,
        maxRedirects: 0, // every hop is validated and followed manually below, never by axios itself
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

      return typeof response.data === 'string' ? response.data : null;
    }
    return null; // too many redirects
  } catch {
    return null;
  }
};

module.exports = { fetchHtml };
