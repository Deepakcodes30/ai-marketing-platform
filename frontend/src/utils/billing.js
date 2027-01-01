// Pure helpers for the billing screens. Nothing here talks to the network. The tax figures are an ESTIMATE shown before paying; the server computes the
// real ones (same rule: GST on the whole amount, CGST+SGST inside the seller's state, IGST outside) and the checkout returns the exact total.

export const TERMS = [1, 3, 6, 12];

// What `plan` costs for `months`: { months, discountPercent, subtotalPaise }, or null when it is not sold for that long.
export const planTerm = (plan, months) => (plan.terms ? plan.terms.find((t) => t.months === months) || null : { months, discountPercent: 0, subtotalPaise: plan.pricePaise * months });
// The periods at least one plan is sold for.
export const offeredTerms = (plans) => TERMS.filter((m) => (plans || []).some((p) => planTerm(p, m)));

const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const formatInr = (paise) => (Number.isFinite(paise) ? inr.format(paise / 100) : '');
// "₹999" when there are no paise, otherwise "₹999.50"
export const formatInrShort = (paise) => (Number.isFinite(paise) ? (paise % 100 === 0 ? inr.format(paise / 100).replace('.00', '') : inr.format(paise / 100)) : '');

export const estimateGst = ({ subtotalPaise, buyerStateCode, sellerStateCode, ratePercent }) => {
  if (!Number.isInteger(subtotalPaise) || subtotalPaise <= 0 || !Number.isFinite(ratePercent)) return null;
  const tax = Math.round((subtotalPaise * ratePercent) / 100);
  const known = !!buyerStateCode && !!sellerStateCode;
  const intra = known && String(buyerStateCode) === String(sellerStateCode);
  const cgst = intra ? Math.floor(tax / 2) : 0;
  const sgst = intra ? tax - cgst : 0;
  return { subtotalPaise, taxPaise: tax, cgstPaise: cgst, sgstPaise: sgst, igstPaise: known && !intra ? tax : 0, totalPaise: subtotalPaise + tax, split: known ? (intra ? 'intra' : 'inter') : 'unknown' };
};

export const termLabel = (months) => (months === 12 ? '12 months (1 year)' : `${months} month${months === 1 ? '' : 's'}`);

export const PAYMENT_STATUS = {
  paid: { label: 'Paid', tone: 'success' },
  refunded: { label: 'Refunded', tone: 'muted' },
  failed: { label: 'Failed', tone: 'danger' },
  mismatch: { label: 'Needs review', tone: 'danger' },
  expired: { label: 'Expired', tone: 'muted' },
  created: { label: 'Not completed', tone: 'muted' },
};
export const paymentStatus = (s) => PAYMENT_STATUS[s] || { label: String(s || ''), tone: 'muted' };

export const paymentTitle = (p, catalog) => {
  if (!p) return '';
  if (p.kind === 'topup') {
    const pack = ((catalog && catalog.packs) || []).find((k) => k.slug === p.item);
    const credits = p.credits || (pack && pack.credits);
    return credits ? `${credits.toLocaleString('en-IN')} credits` : 'Credit pack';
  }
  const plan = ((catalog && catalog.plans) || []).find((k) => k.slug === p.item);
  return `${plan ? plan.name : p.item} plan, ${termLabel(p.months || 1)}`;
};

const GSTIN_RE = /^(0[1-9]|[12][0-9]|3[0-8]|97|99)[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Returns { field: message } for anything wrong; empty when the form can be saved. Mirrors the server rules so the person sees the problem before sending.
export const profileProblems = (f) => {
  const p = {};
  const legalName = (f.legalName || '').trim();
  const address = (f.address || '').trim();
  const gstin = (f.gstin || '').trim().toUpperCase();
  if (legalName.length < 2) p.legalName = 'Enter the business name as it should appear on invoices.';
  if (!f.stateCode) p.stateCode = 'Choose the state.';
  if (address.length < 5) p.address = 'Enter the billing address.';
  if (!EMAIL_RE.test((f.email || '').trim())) p.email = 'Enter an email address for invoices.';
  if (gstin) {
    if (!GSTIN_RE.test(gstin)) p.gstin = 'That GSTIN does not look right (15 characters).';
    else if (f.stateCode && gstin.slice(0, 2) !== f.stateCode) p.gstin = 'The GSTIN starts with a different state than the one chosen.';
  }
  return p;
};

export const emptyProfile = (email = '') => ({ legalName: '', gstin: '', stateCode: '', address: '', email });
export const profileToForm = (profile, fallbackEmail = '') => (profile ? { legalName: profile.legalName || '', gstin: profile.gstin || '', stateCode: profile.stateCode || '', address: profile.address || '', email: profile.email || '' } : emptyProfile(fallbackEmail));

// Why buying cannot start right now, or null. `role` is the person's role in this business.
export const buyBlock = ({ billing, role }) => {
  if (!billing) return null;
  if (!billing.paymentsEnabled) return { code: 'closed', text: 'Online payment is not open yet. Please contact us to change your plan.' };
  if (role && role !== 'owner') return { code: 'owner', text: 'Only a business owner can buy plans or credits.' };
  if (!billing.profile) return { code: 'details', text: 'Add your billing details first, they go on your invoice.' };
  return null;
};

// The checkout steps shown to the person.
export const STEP_TEXT = {
  creating: 'Preparing your order…',
  awaiting: 'Complete the payment in the secure window.',
  confirming: 'Confirming your payment…',
  success: 'Payment received. Your plan and credits are updated.',
  pending: 'We received your payment and are still applying it. This page will update by itself; you do not need to pay again.',
  failed: 'We could not confirm this payment automatically. Nothing has been applied to your account. If money left your account, contact us with the payment details and we will fix it or refund it.',
  cancelled: 'Payment cancelled. You have not been charged.',
  error: 'Something went wrong. You have not been charged.',
};
