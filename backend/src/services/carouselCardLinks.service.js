// Each card of a carousel ad can lead to its own page. This proposes the page for a card from the business's own products, and never invents one: a card is only given a
// link when its words clearly name ONE product that has a page. Pure matching, no AI and no network.
const STOP = new Set(['the', 'a', 'an', 'and', 'or', 'of', 'for', 'to', 'in', 'on', 'with', 'by', 'at', 'from', 'your', 'our', 'new', 'best', 'buy', 'shop', 'now', 'get', 'is', 'it', 'this', 'that', 'only', 'just', 'free', 'sale', 'off', 'all']);
const words = (s) => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter((w) => w.length > 1 && !STOP.has(w));

// A product is named by a card when every distinctive word of its name is in the card's heading or body, and the product has a page.
const share = (productWords, cardWords) => (productWords.length ? productWords.filter((w) => cardWords.has(w)).length / productWords.length : 0);

// slides: [{ heading, body }]; products: [{ name, url }]; adLink: the ad's own link (a card that would go there anyway is left blank)
// -> one entry per slide: { url, source: 'products', product } or null
const propose = (slides, products, adLink) => {
  const candidates = (products || []).filter((p) => p && p.url && words(p.name).length).map((p) => ({ name: p.name, url: p.url, w: words(p.name) }));
  return (slides || []).map((slide) => {
    const cardWords = new Set([...words(slide && slide.heading), ...words(slide && slide.body)]);
    if (!cardWords.size) return null;
    const scored = candidates.map((c) => ({ c, s: share(c.w, cardWords) })).filter((x) => x.s === 1).sort((a, b) => b.c.w.length - a.c.w.length);
    if (!scored.length) return null;
    // two different products fully named by one card (and neither more specific than the other) is ambiguous: leave it
    if (scored.length > 1 && scored[0].c.w.length === scored[1].c.w.length && scored[0].c.url !== scored[1].c.url) return null;
    const best = scored[0].c;
    if (adLink && best.url.replace(/\/+$/, '') === String(adLink).replace(/\/+$/, '')) return null;
    return { url: best.url, source: 'products', product: best.name };
  });
};

module.exports = { propose, words };
