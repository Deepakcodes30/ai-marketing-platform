const cheerio = require('cheerio');
const { URL } = require('url');

const SOCIAL_DOMAINS = {
  instagram: /instagram\.com/i,
  facebook: /facebook\.com/i,
  twitter: /(twitter\.com|x\.com)/i,
  linkedin: /linkedin\.com/i,
  tiktok: /tiktok\.com/i,
  youtube: /youtube\.com/i,
  pinterest: /pinterest\.com/i,
};

// Scans anchor tags for links to known social platforms. This has to be
// deterministic (not AI) because the text-extraction pipeline strips every
// href before the AI ever sees the page — it has no way to "remember" a
// URL it was never shown.
const extractSocialLinks = (html, baseUrl) => {
  const $ = cheerio.load(html);
  const links = {};

  $('a[href]').each((_, el) => {
    const href = $(el).attr('href');
    if (!href) return;

    let absolute;
    try {
      absolute = new URL(href, baseUrl).toString();
    } catch {
      return;
    }

    for (const [platform, pattern] of Object.entries(SOCIAL_DOMAINS)) {
      if (!links[platform] && pattern.test(absolute)) {
        links[platform] = absolute;
      }
    }
  });

  return links;
};

module.exports = { extractSocialLinks };
