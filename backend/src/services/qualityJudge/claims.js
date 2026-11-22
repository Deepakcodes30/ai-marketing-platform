// A deterministic check on what copy PROMISES. A model scoring another model's writing is an editorial opinion; it cannot prove that a price, a discount, a
// guarantee, a deadline, an award, a statistic, a testimonial or a delivery promise is true. This module finds those claims in the text and checks each one against
// what the business actually has on file (the product, the brand profile, the workspace description) and against the person's own words for this piece.
// A claim that is nowhere in those is UNSUPPORTED and blocks the copy until it is removed or the person states it themselves. Pure: text in, findings out.

const norm = (s) => String(s == null ? '' : s).toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim();
const numberOf = (token) => { const m = String(token).match(/\d[\d,]*(?:\.\d+)?/); return m ? String(parseFloat(m[0].replace(/,/g, ''))) : null; };

// Everything the business has said about itself that a claim may rest on. Prices come from the product and its variants.
const approvedText = ({ product, brandProfile, organization, ownWords } = {}) => {
  const parts = [];
  if (product) {
    parts.push(product.name, product.description, product.usp, product.targetAudience, product.category);
    for (const k of ['features', 'benefits']) { const v = product[k]; if (Array.isArray(v)) parts.push(...v.map((x) => (typeof x === 'string' ? x : JSON.stringify(x)))); else if (v) parts.push(JSON.stringify(v)); }
    if (product.price != null) parts.push(String(Number(product.price)));
    for (const v of product.variants || []) { parts.push(v.name); if (v.price != null) parts.push(String(Number(v.price))); }
  }
  if (brandProfile) parts.push(brandProfile.description, brandProfile.mission, brandProfile.positioning, brandProfile.usp, brandProfile.pricing, brandProfile.targetCustomer, ...(Array.isArray(brandProfile.values) ? brandProfile.values : []));
  if (organization) parts.push(organization.description);
  parts.push(ownWords);
  return norm(parts.filter(Boolean).join(' . '));
};

// Each rule: a type, how serious it is, a pattern, and how a match is checked against the approved text.
//   block: the copy cannot be treated as ready while it is there      warn: shown to the person, does not block
const MONEY = /(?:(?:rs\.?|inr|₹|\$|usd|eur|€|£|gbp|aed)\s?\d[\d,]*(?:\.\d+)?|\d[\d,]*(?:\.\d+)?\s?(?:rupees|dollars|usd|inr|euros))/gi;
const RULES = [
  { type: 'price', level: 'block', re: MONEY, check: 'number', label: 'a price' },
  { type: 'discount', level: 'block', re: /\b\d{1,3}\s?%\s?(?:off|discount)\b|\b(?:save|flat|get)\s+(?:up to\s+)?\d{1,3}\s?%/gi, check: 'number', label: 'a discount' },
  { type: 'offer', level: 'block', re: /\b(?:free (?:shipping|delivery|returns|gift|trial|sample)|buy (?:one|1) get (?:one|1)|bogo|cashback|coupon code|promo code)\b/gi, check: 'phrase', label: 'an offer' },
  { type: 'guarantee', level: 'block', re: /\b(?:guarantee[ds]?|money[- ]back|risk[- ]free|no[- ]questions[- ]asked|lifetime warranty|\d+[- ](?:day|year|month)s? (?:warranty|return policy))\b/gi, check: 'phrase', label: 'a guarantee' },
  { type: 'deadline', level: 'block', re: /\b(?:today only|ends? (?:tonight|today|tomorrow|this (?:week|weekend|friday|sunday|month)|on [a-z]+ \d{1,2})|only \d+ (?:hours?|days?) left|\d+ (?:hours?|days?) left|offer (?:ends|expires)|expires? (?:on|in|tonight|today)|until [a-z]+ \d{1,2}|valid (?:till|until|through))\b/gi, check: 'phrase', label: 'a deadline' },
  { type: 'award', level: 'block', re: /\b(?:award[- ]winning|#\s?1\b|no\.\s?1\b|number one|best[- ]sell(?:ing|er)|top[- ]rated|rated \d(?:\.\d)?|\d(?:\.\d)?[- ]star|voted (?:best|#1)|as seen (?:in|on)|featured (?:in|on)|clinically proven|doctor[- ]recommended|dermatologist[- ]tested|certified|world'?s (?:best|first|largest|#1))\b/gi, check: 'phrase', label: 'an award or endorsement' },
  { type: 'statistic', level: 'block', re: /\b\d[\d,.]*\s?(?:\+|k|m)?\s+(?:happy |satisfied |loyal |repeat )?(?:customers|clients|users|people|orders|reviews|brands|stores|subscribers|downloads)\b|\b\d+ out of \d+\b|\b\d+(?:\.\d+)?x (?:faster|more|better|stronger|cheaper|results)\b|\b(?:increase|boost|grow|improve|reduce|cut|lower)\w* [^.!?\n]{0,40}\bby \d+(?:\.\d+)?\s?%/gi, check: 'number', label: 'a statistic' },
  { type: 'delivery', level: 'block', re: /\b(?:(?:next|same)[- ]day (?:delivery|shipping)|deliver(?:ed|y) (?:in|within) \d+|\d+[- ](?:hour|day)s? (?:delivery|shipping)|ships? (?:in|within) \d+|arrives? (?:in|by|within)|express delivery)\b/gi, check: 'phrase', label: 'a delivery promise' },
  { type: 'testimonial', level: 'block', re: /["“][^"”\n]{15,200}["”]\s*[-—–]\s*[A-Z][a-z]+/g, check: 'quote', label: 'a customer quote' },
  // urgency words that are not a checkable promise: shown, never blocking
  { type: 'urgency', level: 'warn', re: /\b(?:limited (?:time|stock|edition|offer)|selling fast|last chance|while (?:stocks?|supplies) last|hurry|don'?t miss out)\b/gi, check: null, label: 'urgency' },
];

const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// "25" is not supported by "25L": a number counts only as a standalone number (a percent, a price, a count), with thousands commas ignored.
const standalone = (text, n, { percent = false } = {}) => new RegExp(`(?<![\\w.])${esc(n)}${percent ? '\\s?%' : '(?![\\w])'}`).test(String(text).replace(/(\d),(?=\d{3})/g, '$1'));
const priceSet = ({ product } = {}) => {
  const s = new Set();
  if (product) { if (product.price != null) s.add(String(Number(product.price))); for (const v of product.variants || []) if (v.price != null) s.add(String(Number(v.price))); }
  return s;
};

const supportedBy = (rule, match, approved, ctx) => {
  if (rule.check === 'number') {
    const n = numberOf(match);
    if (n === null) return false;
    if (rule.type === 'price') return ctx.prices.has(n) || standalone(ctx.own, n) || new RegExp(`(?:rs\\.?|inr|₹|\\$|usd|eur|€|£|gbp|aed)\\s?${esc(n)}`).test(approved.replace(/(\d),(?=\d{3})/g, '$1'));
    if (rule.type === 'discount') return standalone(approved, n, { percent: true });
    return standalone(approved, n) || standalone(approved, n, { percent: true });
  }
  if (rule.check === 'quote') return approved.includes(norm(match).replace(/\s?[-—–]\s?[a-z]+$/, '').replace(/^"|"$/g, '').trim());
  if (rule.check === 'phrase') {
    const m = norm(match);
    if (approved.includes(m)) return true;
    // "guaranteed" / "guarantee" and "free delivery" / "free shipping" support each other
    const stem = m.replace(/(?:ed|s)$/, '');
    if (rule.type === 'guarantee' && /guarantee/.test(m) && /guarantee/.test(approved)) return true;
    if (rule.type === 'offer' && /free (?:shipping|delivery)/.test(m) && /free (?:shipping|delivery)/.test(approved)) return true;
    return stem.length > 3 && approved.includes(stem);
  }
  return true;
};

// copy: { hookText, captions: [{ platform, text, hashtags }] }  or a plain string.   facts: { product, brandProfile, organization, ownWords }
// -> { blocked: [{ type, text, where, reason }], warnings: [...], checked: true }
const checkClaims = (copy, facts = {}) => {
  const pieces = [];
  if (typeof copy === 'string') pieces.push({ where: 'text', text: copy });
  else if (copy) {
    if (copy.hookText) pieces.push({ where: 'hook', text: copy.hookText });
    for (const c of copy.captions || []) if (c && c.text) pieces.push({ where: c.platform || 'caption', text: c.text });
  }
  const approved = approvedText(facts);
  const ctx = { prices: priceSet(facts), own: norm(facts.ownWords) };
  const blocked = []; const warnings = []; const seen = new Set();
  for (const piece of pieces) {
    for (const rule of RULES) {
      rule.re.lastIndex = 0;
      let m;
      while ((m = rule.re.exec(piece.text)) !== null) {
        const text = m[0].trim();
        const key = `${rule.type}:${norm(text)}`;
        if (seen.has(key)) continue;
        if (rule.level === 'warn') { seen.add(key); warnings.push({ type: rule.type, text, where: piece.where, reason: `"${text}" is urgency the business has not stated, so it cannot be checked.` }); continue; }
        if (supportedBy(rule, text, approved, ctx)) continue;
        seen.add(key);
        blocked.push({ type: rule.type, text, where: piece.where, reason: `"${text}" is ${rule.label} that is not in the product facts, brand profile or what you wrote for this piece.` });
      }
    }
  }
  return { blocked, warnings, checked: true };
};

// The notes handed back to the writer when a draft is regenerated.
const claimNotes = (claims) => (claims && claims.blocked ? claims.blocked.map((c) => `Remove or rewrite ${c.text} (${c.type}): it is not a verified fact about this business. State only what the product facts and brand profile say.`) : []);

module.exports = { checkClaims, claimNotes, approvedText, RULES };
