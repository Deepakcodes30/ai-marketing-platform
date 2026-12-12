// Turns a customer's details into what an ad platform wants for matching a purchase to a person: each value tidied the way the platform specifies, then
// SHA-256 hashed. Nothing readable leaves this file. A value that is missing or unusable is simply left out (an unmatched field is better than a wrong one).
const crypto = require('crypto');

const sha256 = (s) => crypto.createHash('sha256').update(String(s), 'utf8').digest('hex');
const clean = (v) => (v === undefined || v === null ? '' : String(v).trim());

const email = (v) => {
  const e = clean(v).toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) ? e : null;
};

// digits only, with the country code. A number without one ("98765 43210") cannot be matched reliably, so it is dropped instead of guessed.
const phone = (v) => {
  const raw = clean(v);
  const digits = raw.replace(/\D/g, '').replace(/^0+/, '');
  if (!digits) return null;
  if (raw.startsWith('+') || raw.startsWith('00')) return digits.length >= 8 && digits.length <= 15 ? digits : null;
  return digits.length >= 11 && digits.length <= 15 ? digits : null;
};

// lowercase letters (any language) and nothing else: no spaces, digits or punctuation
const letters = (v) => {
  const s = clean(v).toLowerCase().replace(/[^\p{L}]/gu, '');
  return s || null;
};

const state = (v) => {
  const s = clean(v).toLowerCase().replace(/[^a-z]/g, '');
  return s.length === 2 ? s : letters(v);
};

const zip = (v, country) => {
  const s = clean(v).toLowerCase().replace(/[\s-]/g, '');
  if (!s) return null;
  return String(country || '').toLowerCase() === 'us' ? s.slice(0, 5) : s;
};

const country = (v) => {
  const s = clean(v).toLowerCase();
  return /^[a-z]{2}$/.test(s) ? s : null;
};

const h = (v) => (v ? sha256(v) : null);

// customer: { email, phone, firstName, lastName, city, state, zip, country, id } -> { em, ph, fn, ln, ct, st, zp, country, external_id }
const hashedUserData = (c = {}) => {
  const cc = country(c.country);
  const out = {
    em: h(email(c.email)),
    ph: h(phone(c.phone)),
    fn: h(letters(c.firstName)),
    ln: h(letters(c.lastName)),
    ct: h(letters(c.city)),
    st: h(state(c.state)),
    zp: h(zip(c.zip, cc)),
    country: h(cc),
    external_id: h(clean(c.id)),
  };
  for (const k of Object.keys(out)) if (!out[k]) delete out[k];
  return out;
};

// The Meta click id cookie value, rebuilt from the "fbclid" in the page address the shopper first landed on.
const fbcFromUrl = (url, whenMs) => {
  try {
    const u = new URL(String(url || ''), 'https://x.invalid');
    const id = u.searchParams.get('fbclid');
    return id && /^[\w-]{10,500}$/.test(id) ? `fb.1.${whenMs}.${id}` : null;
  } catch { return null; }
};

// ---- Google Ads wants its own tidying: an email without Gmail's dots and "+tag", and a phone number in international form WITH the leading "+".
const googleEmail = (v) => {
  const e = email(v);
  if (!e) return null;
  const [local, domain] = e.split('@');
  if (domain === 'gmail.com' || domain === 'googlemail.com') return `${local.split('+')[0].replace(/\./g, '')}@gmail.com`;
  return e;
};
const googlePhone = (v) => { const d = phone(v); return d ? `+${d}` : null; };

// { hashedEmail, hashedPhoneNumber } - only what is usable.
const googleUserData = (c = {}) => {
  const out = { hashedEmail: h(googleEmail(c.email)), hashedPhoneNumber: h(googlePhone(c.phone)) };
  for (const k of Object.keys(out)) if (!out[k]) delete out[k];
  return out;
};

// The Google click id on the page the shopper landed on. gclid beats wbraid beats gbraid (Google's own order of preference).
const googleClickFromUrl = (url) => {
  try {
    const u = new URL(String(url || ''), 'https://x.invalid');
    for (const type of ['gclid', 'wbraid', 'gbraid']) {
      const value = u.searchParams.get(type);
      if (value && /^[\w-]{10,500}$/.test(value)) return { type, value };
    }
  } catch { /* not a link */ }
  return null;
};

module.exports = { sha256, hashedUserData, fbcFromUrl, googleUserData, googleClickFromUrl, normalize: { googleEmail, googlePhone,  email, phone, letters, state, zip, country } };
