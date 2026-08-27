const cheerio = require('cheerio');
const { assertPublicHttpUrl } = require('../utils/ssrfGuard.util');
const { fetchHtml } = require('../utils/httpFetch.util');
const { extractBrandStyle } = require('./brandStyleExtractor.service');

const SUBPATHS = ['', '/about', '/about-us', '/pricing', '/contact', '/contact-us', '/faq', '/faqs'];
const MAX_TEXT_PER_PAGE = 15000; // characters, keeps the AI prompt a sane size

const extractReadableText = (html) => {
  const $ = cheerio.load(html);
  $('script, style, noscript, svg, nav, footer').remove();
  const title = $('title').text().trim();
  const text = $('body').text().replace(/\s+/g, ' ').trim();
  return { title, text: text.slice(0, MAX_TEXT_PER_PAGE) };
};

const scrapeWebsite = async (baseUrlInput) => {
  const parsed = await assertPublicHttpUrl(baseUrlInput);
  const base = `${parsed.protocol}//${parsed.host}`;

  const pages = [];
  let homepageHtml = null;

  for (const subpath of SUBPATHS) {
    const url = `${base}${subpath}`;
    const html = await fetchHtml(url);
    if (!html) continue;

    const { title, text } = extractReadableText(html);
    if (text.length > 50) {
      if (subpath === '' && !homepageHtml) {
        homepageHtml = html;
      }
      pages.push({ url, title, text });
    }
  }

  if (pages.length === 0) {
    throw new Error('Could not retrieve any readable content from this website.');
  }

  // Colors and fonts live in CSS, which extractReadableText strips out
  // entirely — this runs as a separate, non-AI pass against the raw
  // homepage HTML. Best-effort: never fails the whole import if it can't
  // find anything.
  let brandStyle = { colors: [], fonts: [] };
  if (homepageHtml) {
    try {
      brandStyle = await extractBrandStyle(homepageHtml, base);
    } catch {
      // leave brandStyle empty rather than failing the import over this
    }
  }

  return { pages, brandStyle, homepageHtml };
};

module.exports = { scrapeWebsite };
