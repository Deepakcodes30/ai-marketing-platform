// Finds generic marketing copy by rule: stock phrases, list promises, cliche openers, stock CTAs, AI-sounding constructions, vague benefits, and statistics
// that are not in the business's own facts. Pure functions: no model, no database.
const { RULES, STAT_RES, WEIGHTS, GENERIC_AT } = require('./patterns');

const MAX_PHRASE = 60;
const norm = (s) => String(s == null ? '' : s).replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[\u0000-\u001F\u007F<>]/g, ' ').replace(/\s+/g, ' ').trim();
const clip = (s) => { const t = norm(s); return t.length > MAX_PHRASE ? `${t.slice(0, MAX_PHRASE - 1)}…` : t; };
const OPEN_CHARS = 140;
const CLOSE_CHARS = 140;

// The pieces of a piece of content, each with where it sits. subject: { hook, cta, captions: [{text}], slides: [{headline, body}] }
const unitsOf = (subject) => {
  const units = [];
  if (subject.hook) units.push({ where: 'hook', text: norm(subject.hook) });
  if (subject.cta) units.push({ where: 'cta', text: norm(subject.cta) });
  for (const c of subject.captions || []) if (c && c.text) units.push({ where: 'caption', text: norm(c.text) });
  (subject.slides || []).forEach((sl, i) => {
    if (!sl) return;
    // the first and last frame are the hook and the call to action, already covered when the caller sets them; scanning them again would double count
    if (sl.headline) units.push({ where: i === 0 ? 'hook' : 'slide', text: norm(sl.headline), dup: i === 0 && !!subject.hook || i === (subject.slides.length - 1) && !!subject.cta });
    if (sl.body) units.push({ where: 'slide', text: norm(sl.body) });
  });
  return units.filter((u) => !u.dup && u.text);
};

const numbersIn = (text) => new Set((norm(text).match(/\d[\d,]*(?:\.\d+)?/g) || []).map((n) => n.replace(/,/g, '').replace(/\.0+$/, '')));
const escapeRe = (w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// options: { grounding: text of the business facts, allow: [phrases the brand uses on purpose] }
const detect = (subject, { grounding = '', allow = [] } = {}) => {
  const allowRes = allow.map((w) => String(w).trim()).filter((w) => w.length > 2).map((w) => new RegExp(escapeRe(norm(w)), 'i'));
  const allowed = (phrase) => allowRes.some((re) => re.test(phrase));
  const found = [];
  const seen = new Set();
  const add = (f) => { const key = `${f.code}|${f.phrase.toLowerCase()}`; if (!seen.has(key)) { seen.add(key); found.push(f); } };

  for (const u of unitsOf(subject)) {
    for (const rule of RULES) {
      // the CTA rules look at the call to action and at the end of captions; a stock CTA in the middle of a caption is not a CTA
      if (rule.category === 'generic_cta' && rule.code === 'generic_cta' && !(u.where === 'cta' || u.where === 'caption' || u.where === 'slide')) continue;
      const hay = rule.scope === 'open' ? u.text.slice(0, OPEN_CHARS) : (rule.scope === 'close' && u.where === 'caption') ? u.text.slice(-CLOSE_CHARS) : u.text;
      const m = hay.match(rule.re);
      if (!m) continue;
      const phrase = clip(m[0]);
      if (allowed(phrase)) continue;
      add({ code: rule.code, category: rule.category, severity: rule.severity, weight: WEIGHTS[rule.severity], phrase, where: u.where, note: rule.note });
    }
  }

  // statistics that the business's own facts do not contain
  const ground = numbersIn(grounding);
  for (const u of unitsOf(subject)) {
    for (const re of STAT_RES) {
      for (const m of u.text.matchAll(re)) {
        const nums = [...numbersIn(m[0])];
        if (!nums.length || nums.every((n) => ground.has(n))) continue;
        const phrase = clip(m[0]);
        if (allowed(phrase)) continue;
        add({ code: 'unsupported_stat', category: 'unsupported_claim', severity: 'high', weight: WEIGHTS.high, phrase, where: u.where, note: 'remove this statistic or replace it with a figure that appears in the business facts' });
      }
    }
  }
  return found;
};

const scoreOf = (findings) => findings.reduce((a, f) => a + f.weight, 0);
const isGeneric = (findings, modelScore) => scoreOf(findings) >= GENERIC_AT || (Number.isFinite(modelScore) && modelScore >= 7);

module.exports = { detect, scoreOf, isGeneric, unitsOf, norm, clip, numbersIn };
