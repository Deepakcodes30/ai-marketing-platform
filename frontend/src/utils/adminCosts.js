// AI Provider & Cost screen: wording and form checks. Pure helpers; the server validates everything again.
export const COST_TABS = [['month', 'Month'], ['actions', 'By action'], ['prices', 'Prices'], ['invoices', 'Invoices']];

// The one sentence that keeps an estimate from being taken for a bill.
export const ESTIMATE = 'AI costs are estimates: the usage of each call times the prices entered here. What a provider really charged is on its invoice.';

export const PROVIDER_NAMES = { anthropic: 'Anthropic', gemini: 'Google Gemini', 'google-tts': 'Google Text-to-Speech', fal: 'fal.ai' };
export const providerName = (p) => PROVIDER_NAMES[p] || p;

const SYMBOL = { INR: '₹', USD: '$' };
// an amount in units (rupees or dollars) -> "₹1,234.50"; unknown stays a dash, never 0
export const amount = (value, currency = 'INR') => (value === null || value === undefined ? '—' : `${value < 0 ? '−' : ''}${SYMBOL[currency] || `${currency} `}${Math.abs(value).toLocaleString(currency === 'INR' ? 'en-IN' : 'en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
export const count = (n) => Number(n || 0).toLocaleString('en-IN');
export const dayText = (value) => (value ? new Date(value).toLocaleDateString('en-IN', { dateStyle: 'medium', timeZone: 'UTC' }) : '');
export const today = (now = new Date()) => now.toISOString().slice(0, 10);
export const thisMonth = (now = new Date()) => now.toISOString().slice(0, 7);

export const usageText = (r) => [
  r.inputTokens || r.outputTokens ? `${count(r.inputTokens)} tokens in, ${count(r.outputTokens)} out` : '',
  r.images ? `${count(r.images)} pictures` : '',
  r.videos ? `${count(r.videos)} videos` : '',
  r.characters ? `${count(r.characters)} characters` : '',
].filter(Boolean).join(' · ') || 'no usage reported';

const REASONS = {
  neverPriced: 'recorded before costs were saved',
  noPrice: 'no price for the model',
  noFx: 'no exchange rate',
  unreported: 'the provider reported no usage',
};
export const reasonLines = (reasons) => Object.entries(REASONS).filter(([k]) => reasons?.[k]).map(([k, words]) => `${count(reasons[k])} ${words}`);

// Which price boxes make sense for a model, going by what it is used for (everything is offered when unsure).
export const fieldsFor = (model) => {
  if (model.provider === 'google-tts') return ['perMillionCharacters'];
  if (model.provider === 'fal') return ['perVideo'];
  const tokens = ['inputPerMTok', 'outputPerMTok', 'cachedInputPerMTok'];
  if (/image/.test(model.model)) return [...tokens, 'perImage'];
  return tokens;
};

const DECIMAL = /^\d+(\.\d{1,9})?$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const need = (value) => value.trim().length >= 3;

export const rateValues = (form) => {
  const problems = [];
  const prices = {};
  for (const [key, raw] of Object.entries(form.prices)) {
    const value = String(raw).trim();
    if (!value) continue;
    if (!DECIMAL.test(value)) problems.push('Prices are numbers, with at most 9 decimal places.');
    else prices[key] = Number(value);
  }
  if (!Object.keys(prices).length && !problems.length) problems.push('Enter at least one price.');
  if (!DAY.test(form.effectiveFrom)) problems.push('Choose the date the price applies from.');
  if (!need(form.source)) problems.push('Say where the price comes from.');
  return problems.length ? { problems: [...new Set(problems)] } : { values: { currency: form.currency, prices, effectiveFrom: form.effectiveFrom, source: form.source.trim() } };
};

export const fxValues = (form) => {
  const problems = [];
  const rate = form.rate.trim();
  if (!/^\d+(\.\d{1,6})?$/.test(rate) || !(Number(rate) > 0)) problems.push('Enter how many rupees one US dollar is, for example 88.5.');
  if (!DAY.test(form.effectiveFrom)) problems.push('Choose the date the rate applies from.');
  if (!need(form.source)) problems.push('Say where the rate comes from.');
  return problems.length ? { problems } : { values: { rate: Number(rate), effectiveFrom: form.effectiveFrom, source: form.source.trim() } };
};

export const invoiceValues = (form) => {
  const problems = [];
  const value = form.amount.trim();
  if (!/^\d+(\.\d{1,6})?$/.test(value)) problems.push('Enter the invoice amount as a number.');
  if (!DAY.test(form.periodStart) || !DAY.test(form.periodEnd)) problems.push('Choose the first and last day the invoice covers.');
  else if (form.periodEnd < form.periodStart) problems.push('The period ends before it starts.');
  if (!form.reference.trim()) problems.push('Enter the invoice number.');
  return problems.length ? { problems } : { values: { provider: form.provider, periodStart: form.periodStart, periodEnd: form.periodEnd, amount: Number(value), currency: form.currency, reference: form.reference.trim() } };
};

export const pricesText = (prices, currency, labels) => Object.entries(prices).map(([k, v]) => `${labels[k] || k}: ${SYMBOL[currency] || ''}${v}`).join(' · ');

export const differenceText = (invoice) => {
  if (!invoice.difference) return 'Matches';
  const way = invoice.difference > 0 ? 'more' : 'less';
  return `Invoice is ${amount(Math.abs(invoice.difference), invoice.currency)} ${way} than the estimate${invoice.differencePercent === null ? '' : ` (${Math.abs(invoice.differencePercent)}%)`}`;
};
