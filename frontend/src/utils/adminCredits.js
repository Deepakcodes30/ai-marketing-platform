// Credit Management screen: turning what applies now into a form and back, and wording it. Pure helpers; the server validates everything again.
import { rupees } from './adminPricing';

export const CREDIT_TABS = [
  { key: 'actions', label: 'Action costs' },
  { key: 'packs', label: 'Credit packs' },
  { key: 'rules', label: 'Credit rules' },
  { key: 'business', label: 'Business credits' },
  { key: 'check', label: 'Ledger check' },
];

const creditsText = (n) => `${Number(n).toLocaleString('en-IN')} credit${n === 1 ? '' : 's'}`;
export const costLabel = (v) => (v.charged ? creditsText(v.credits) : 'Free');
export const packLabel = (v) => `${creditsText(v.credits)} for ${rupees(v.pricePaise)} + GST${v.onSale ? '' : ', off sale'}`;
export const rulesLabel = (v) => `Bought credits ${v.topupValidDays} days · returned credits ${v.refundValidDays} days · ${v.slideRegenerations} free slide remakes`;
export const versionLabel = (kind, values) => ({ action: costLabel, pack: packLabel, policy: rulesLabel }[kind](values));

const WHOLE = /^\d+$/;
const whole = (raw, min, max) => { const s = String(raw ?? '').trim(); return WHOLE.test(s) && Number(s) >= min && Number(s) <= max ? Number(s) : null; };

// A form (all text, so it can be half typed) -> { values } or { problems: [text] }
export const actionForm = (v) => ({ charged: v.charged, credits: String(v.credits) });
export const actionValues = (form) => {
  const credits = whole(form.credits, 1, 100000);
  if (form.charged && credits === null) return { problems: ['The cost must be a whole number, 1 or more. Untick "Charge for this" to make it free.'] };
  return { values: { charged: form.charged, credits: credits ?? 1 } };
};

const priceToPaise = (raw) => {
  const s = String(raw).trim();
  return /^\d+(\.\d{1,2})?$/.test(s) && Number(s) >= 1 && Number(s) <= 1000000 ? Math.round(Number(s) * 100) : null;
};
export const packForm = (v) => ({ onSale: v ? v.onSale : true, credits: v ? String(v.credits) : '', price: v ? String(v.pricePaise / 100) : '' });
export const packValues = (form) => {
  const credits = whole(form.credits, 1, 10000000);
  const pricePaise = priceToPaise(form.price);
  const problems = [...(credits === null ? ['Credits must be a whole number, 1 or more.'] : []), ...(pricePaise === null ? ['The price must be from ₹1 to ₹10,00,000, with at most two decimals.'] : [])];
  return problems.length ? { problems } : { values: { onSale: form.onSale, credits, pricePaise } };
};

export const RULE_FIELDS = [
  { key: 'topupValidDays', min: 30, max: 3650, hint: '30 to 3650. Applies to packs bought after the change.' },
  { key: 'refundValidDays', min: 1, max: 365, hint: '1 to 365. Used when an action fails after its credits’ own date has passed.' },
  { key: 'slideRegenerations', min: 0, max: 10, hint: '0 to 10. Remaking a slide costs no credits.' },
];
export const rulesForm = (v) => Object.fromEntries(RULE_FIELDS.map((f) => [f.key, String(v[f.key])]));
export const rulesValues = (labels) => (form) => {
  const values = {};
  const problems = [];
  for (const f of RULE_FIELDS) {
    values[f.key] = whole(form[f.key], f.min, f.max);
    if (values[f.key] === null) problems.push(`${labels[f.key] || f.key}: enter a whole number from ${f.min} to ${f.max}.`);
  }
  return problems.length ? { problems } : { values };
};

// The correction form -> { body } or { problems }. `limit` is the most this administrator's role may adjust at once (null: no limit).
export const adjustmentBody = ({ direction, amount, expiresInDays }, limit = null) => {
  const n = whole(amount, 1, 1000000);
  const days = String(expiresInDays ?? '').trim();
  const problems = [];
  if (n === null) problems.push('Enter how many credits, as a whole number.');
  else if (limit !== null && n > limit) problems.push(`Your role can adjust at most ${limit} credits at a time.`);
  if (direction === 'add' && days && whole(days, 1, 3650) === null) problems.push('Valid days must be 1 to 3650, or empty for no expiry.');
  return problems.length ? { problems } : { body: { direction, amount: n, ...(direction === 'add' ? { expiresInDays: days ? Number(days) : null } : {}) } };
};

// Names one submission, so pressing twice (or a retry) cannot change the balance twice.
export const newRequestKey = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;

export const MODE_WORDS = { off: 'Not charged (billing off)', shadow: 'Measured, not charged', enforce: 'Charged' };
export const SOURCE_NAMES = { plan: 'Plan', topup: 'Bought', comp: 'Complimentary', adjustment: 'Added by team' };
export const FINDING_WORDS = { error: 'Problem', warn: 'Warning' };
