const axios = require('axios');
const cheerio = require('cheerio');
const { assertPublicHttpUrl } = require('../utils/ssrfGuard.util');

const SUBPATHS = ['', '/about', '/about-us', '/pricing', '/contact', '/contact-us', '/faq', '/faqs'];
const FETCH_TIMEOUT_MS = 8000;
const MAX_HTML_SIZE = 2 * 1024 * 1024; // 2MB per page
const MAX_TEXT_PER_PAGE = 15000; // characters, keeps the AI prompt a sane size

const extractReadableText = (html) => {
  const $ = cheerio.load(html);
  $('script, style, noscript, svg, nav, footer').remove();
  const title = $('title').text().trim();
  const text = $('body').text().replace(/\s+/g, ' ').trim();
  return { title, text: text.slice(0, MAX_TEXT_PER_PAGE) };
};

const fetchPage = async (url) => {
  try {
    const response = await axios.get(url, {
      timeout: FETCH_TIMEOUT_MS,
      maxContentLength: MAX_HTML_SIZE,
      maxRedirects: 5,
      headers: { 'User-Agent': 'AIMarketingPlatform-WebsiteImporter/1.0' },
      validateStatus: (status) => status < 400,
    });

    // If the request was redirected, re-validate the final destination —
    // otherwise a malicious site could 302 us somewhere internal.
    const finalUrl = response.request?.res?.responseUrl;
    if (finalUrl) {
      await assertPublicHttpUrl(finalUrl);
    }

    if (typeof response.data !== 'string') return null;
    return extractReadableText(response.data);
  } catch {
    // A subpage not existing (404) or timing out is expected and fine —
    // we just skip it rather than failing the whole import.
    return null;
  }
};

const scrapeWebsite = async (baseUrlInput) => {
  const parsed = await assertPublicHttpUrl(baseUrlInput);
  const base = `${parsed.protocol}//${parsed.host}`;

  const pages = [];
  for (const subpath of SUBPATHS) {
    const page = await fetchPage(`${base}${subpath}`);
    if (page && page.text.length > 50) {
      pages.push({ url: `${base}${subpath}`, ...page });
    }
  }

  if (pages.length === 0) {
    throw new Error('Could not retrieve any readable content from this website.');
  }

  return pages;
};

module.exports = { scrapeWebsite };
