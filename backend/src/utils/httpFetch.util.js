const axios = require('axios');
const { assertPublicHttpUrl } = require('./ssrfGuard.util');

const FETCH_TIMEOUT_MS = 8000;
const MAX_HTML_SIZE = 2 * 1024 * 1024; // 2MB per page

// Fetches a URL's raw HTML with the same safety guarantees everywhere it's
// used: only http/https, re-validated after redirects, size/time capped.
// Returns null on any failure (404, timeout, blocked) rather than throwing
// — callers treat "page not available" as a normal, expected outcome.
const fetchHtml = async (url) => {
  try {
    const response = await axios.get(url, {
      timeout: FETCH_TIMEOUT_MS,
      maxContentLength: MAX_HTML_SIZE,
      maxRedirects: 5,
      headers: { 'User-Agent': 'AIMarketingPlatform-WebsiteImporter/1.0' },
      validateStatus: (status) => status < 400,
    });

    const finalUrl = response.request?.res?.responseUrl;
    if (finalUrl) {
      await assertPublicHttpUrl(finalUrl);
    }

    return typeof response.data === 'string' ? response.data : null;
  } catch {
    return null;
  }
};

module.exports = { fetchHtml };
