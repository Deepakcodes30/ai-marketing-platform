// Subscription & Pricing screen: turning a plan into a form and back. Pure helpers; the server validates everything again.
export const BILLING_MONTHS = [1, 3, 6, 12];

export const rupees = (paise) => (paise === null || paise === undefined ? 'No price' : `₹${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`);
export const monthsText = (m) => (m === 1 ? '1 month' : `${m} months`);
export const termsText = (terms) => terms.map((t) => `${monthsText(t.months)}${t.discountPercent ? ` (${t.discountPercent}% off)` : ''}`).join(', ');
export const dateText = (value) => (value ? new Date(value).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '');

const text = (v) => (v === null || v === undefined ? '' : String(v));
// values (from the server) -> form fields (all text, so they can be half typed)
export const formFromValues = (values) => ({
  onSale: values.onSale,
  price: values.pricePaise === null ? '' : String(values.pricePaise / 100),
  monthlyCredits: text(values.monthlyCredits),
  trialDays: text(values.trialDays),
  terms: Object.fromEntries(BILLING_MONTHS.map((m) => { const t = values.terms.find((x) => x.months === m); return [m, { offered: !!t, discount: t && t.discountPercent ? String(t.discountPercent) : '' }]; })),
  limits: Object.fromEntries(Object.entries(values.limits).map(([k, v]) => [k, text(v)])),
  features: [...values.features],
});

const WHOLE = /^\d+$/;
const wholeIn = (s, min, max) => WHOLE.test(s) && Number(s) >= min && Number(s) <= max;

// form -> { values } or { problems: [text] }
export const valuesFromForm = (form) => {
  const problems = [];
  const price = form.price.trim();
  let pricePaise = null;
  if (price) {
    if (!/^\d+(\.\d{1,2})?$/.test(price) || Number(price) < 1) problems.push('The price must be at least ₹1, with at most two decimals. Leave it empty for no price.');
    else pricePaise = Math.round(Number(price) * 100);
  }
  if (!wholeIn(form.monthlyCredits.trim(), 1, 10000000)) problems.push('Included credits must be a whole number, 1 or more.');
  const days = form.trialDays.trim();
  if (days && !wholeIn(days, 1, 365)) problems.push('Trial length must be 1 to 365 days, or empty.');
  const terms = [];
  for (const m of BILLING_MONTHS) {
    const t = form.terms[m];
    if (!t.offered) continue;
    const discount = t.discount.trim() || '0';
    if (!wholeIn(discount, 0, 90)) problems.push(`The discount for ${monthsText(m)} must be a whole number from 0 to 90.`);
    terms.push({ months: m, discountPercent: Number(discount) });
  }
  if (!terms.length) problems.push('Offer at least one billing period.');
  const limits = {};
  for (const [key, raw] of Object.entries(form.limits)) {
    const value = raw.trim();
    if (value && !wholeIn(value, 0, 100000)) problems.push('Limits must be whole numbers. Leave one empty for unlimited.');
    limits[key] = value ? Number(value) : null;
  }
  if (problems.length) return { problems: [...new Set(problems)] };
  return { values: { onSale: form.onSale, pricePaise, monthlyCredits: Number(form.monthlyCredits), trialDays: days ? Number(days) : null, terms, limits, features: [...form.features].sort() } };
};

// A datetime-local value is the person's own clock; the server is sent the moment itself.
export const effectiveFrom = (mode, local) => {
  if (mode !== 'later') return { effectiveAt: null };
  const at = local ? new Date(local) : null;
  if (!at || Number.isNaN(at.getTime()) || at.getTime() < Date.now() + 60000) return { problem: 'Choose a date and time in the future.' };
  return { effectiveAt: at.toISOString() };
};

export const byCategory = (features) => {
  const groups = new Map();
  for (const f of features) { const key = (f.category || 'other').replace(/_/g, ' '); groups.set(key, [...(groups.get(key) || []), f]); }
  return [...groups.entries()];
};
export const STATE_WORDS = { applied: 'Took effect', scheduled: 'Scheduled', cancelled: 'Cancelled' };
export const SOURCE_WORDS = { admin: 'Published here', backfill: 'Copied when pricing history began', mirror: 'Changed outside the panel' };
