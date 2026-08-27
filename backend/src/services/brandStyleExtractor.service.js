const cheerio = require('cheerio');
const axios = require('axios');
const { URL } = require('url');

const HEX_COLOR_REGEX = /#([0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b/g;
const MAX_STYLESHEETS = 2;
const FETCH_TIMEOUT_MS = 5000;
const MAX_CSS_SIZE = 500 * 1024;

const normalizeHex = (hex) => {
  let h = hex.toLowerCase();
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  return `#${h}`;
};

// Filters out near-white, near-black, and desaturated grays — these show up
// constantly in CSS (text, borders, backgrounds) but aren't "brand colors."
const isNeutral = (hex) => {
  const h = hex.slice(1);
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  const luminance = 0.299 * r + 0.587 * g + 0.114 * b;
  const saturation = Math.max(r, g, b) - Math.min(r, g, b);
  return luminance > 245 || luminance < 15 || saturation < 12;
};

const extractColorsFromCss = (cssText, counts) => {
  const matches = cssText.match(HEX_COLOR_REGEX) || [];
  for (const match of matches) {
    const normalized = normalizeHex(match.slice(1));
    if (!isNeutral(normalized)) {
      counts[normalized] = (counts[normalized] || 0) + 1;
    }
  }
};

const extractFontsFromCss = (cssText, fontSet) => {
  const fontFamilyRegex = /font-family\s*:\s*([^;{}]+)/gi;
  let match;
  while ((match = fontFamilyRegex.exec(cssText))) {
    const primary = match[1].split(',')[0].trim().replace(/['"]/g, '');
    if (primary && !/^(inherit|initial|unset)$/i.test(primary)) {
      fontSet.add(primary);
    }
  }
};

const extractGoogleFontNames = ($, fontSet) => {
  $('link[href*="fonts.googleapis.com"]').each((_, el) => {
    const href = $(el).attr('href') || '';
    try {
      const url = new URL(href, 'https://dummy-base.example');
      url.searchParams.getAll('family').forEach((f) => {
        const name = f.split(':')[0].replace(/\+/g, ' ').trim();
        if (name) fontSet.add(name);
      });
    } catch {
      // malformed URL - skip
    }
  });
};

const fetchStylesheet = async (href) => {
  try {
    const response = await axios.get(href, {
      timeout: FETCH_TIMEOUT_MS,
      maxContentLength: MAX_CSS_SIZE,
      headers: { 'User-Agent': 'AIMarketingPlatform-WebsiteImporter/1.0' },
      validateStatus: (status) => status < 400,
    });
    return typeof response.data === 'string' ? response.data : '';
  } catch {
    return '';
  }
};

// Best-effort only — a heuristic, not a guarantee. Works well for typical
// sites (inline styles, Google Fonts, linked stylesheets) but can surface a
// stray CSS color that isn't really "the brand color." Always reviewed by
// the user before being applied to anything.
const extractBrandStyle = async (html, baseUrl) => {
  const $ = cheerio.load(html);
  const colorCounts = {};
  const fontSet = new Set();

  const inlineStyleBlocks = $('style').text();
  extractColorsFromCss(inlineStyleBlocks, colorCounts);
  extractFontsFromCss(inlineStyleBlocks, fontSet);

  $('[style]').each((_, el) => {
    const inline = $(el).attr('style') || '';
    extractColorsFromCss(inline, colorCounts);
    extractFontsFromCss(inline, fontSet);
  });

  extractGoogleFontNames($, fontSet);

  const stylesheetLinks = $('link[rel="stylesheet"]')
    .map((_, el) => $(el).attr('href'))
    .get()
    .filter(Boolean)
    .slice(0, MAX_STYLESHEETS);

  for (const href of stylesheetLinks) {
    let absoluteUrl;
    try {
      absoluteUrl = new URL(href, baseUrl).toString();
    } catch {
      continue;
    }
    const cssText = await fetchStylesheet(absoluteUrl);
    if (cssText) {
      extractColorsFromCss(cssText, colorCounts);
      extractFontsFromCss(cssText, fontSet);
    }
  }

  const colors = Object.entries(colorCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([hex]) => hex);

  const fonts = Array.from(fontSet).slice(0, 3);

  return { colors, fonts };
};

module.exports = { extractBrandStyle };
