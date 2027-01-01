import test from 'node:test';
import assert from 'node:assert/strict';
import { amount, rateValues, fxValues, invoiceValues, fieldsFor, reasonLines, usageText, differenceText } from '../src/utils/adminCosts.js';
import { ADMIN_SECTIONS, actionLabel } from '../src/utils/admin.js';

test('an unknown amount is a dash, never zero', () => {
  assert.equal(amount(null), '—');
  assert.equal(amount(0), '₹0.00');
  assert.equal(amount(-1234.5), '−₹1,234.50');
  assert.equal(amount(9, 'USD'), '$9.00');
});

test('a price needs at least one number, a date and a source', () => {
  const form = { currency: 'USD', prices: { inputPerMTok: '3', outputPerMTok: ' ' }, effectiveFrom: '2027-01-01', source: ' pricing page ' };
  assert.deepEqual(rateValues(form), { values: { currency: 'USD', prices: { inputPerMTok: 3 }, effectiveFrom: '2027-01-01', source: 'pricing page' } });
  assert.deepEqual(rateValues({ ...form, prices: { inputPerMTok: '' } }).problems, ['Enter at least one price.']);
  for (const bad of ['-1', 'three', '0.0000000001', '1,5']) assert.ok(rateValues({ ...form, prices: { inputPerMTok: bad } }).problems, bad);
  assert.equal(rateValues({ ...form, effectiveFrom: '', source: '' }).problems.length, 2);
});

test('an exchange rate is a positive number of rupees', () => {
  assert.deepEqual(fxValues({ rate: '88.5', effectiveFrom: '2027-01-01', source: 'bank' }).values.rate, 88.5);
  for (const bad of ['0', '', '-5', 'x']) assert.ok(fxValues({ rate: bad, effectiveFrom: '2027-01-01', source: 'bank' }).problems, bad);
});

test('an invoice needs an amount, a period that runs forwards and a number', () => {
  const form = { provider: 'fal', periodStart: '2027-01-01', periodEnd: '2027-01-31', amount: '12.34', currency: 'USD', reference: ' F-1 ' };
  assert.equal(invoiceValues(form).values.reference, 'F-1');
  assert.deepEqual(invoiceValues({ ...form, periodEnd: '2026-12-01' }).problems, ['The period ends before it starts.']);
  assert.equal(invoiceValues({ ...form, amount: '', reference: '' }).problems.length, 2);
  assert.equal(differenceText({ difference: 0 }), 'Matches');
  assert.equal(differenceText({ difference: -2, differencePercent: -20, currency: 'USD' }), 'Invoice is $2.00 less than the estimate (20%)');
});

test('the screen shows the price boxes that fit the model, and says why a cost is missing', () => {
  assert.deepEqual(fieldsFor({ provider: 'fal', model: 'x' }), ['perVideo']);
  assert.ok(fieldsFor({ provider: 'gemini', model: 'gemini-2.5-flash-image' }).includes('perImage'));
  assert.ok(!fieldsFor({ provider: 'anthropic', model: 'claude-sonnet-5' }).includes('perImage'));
  assert.deepEqual(reasonLines({ noPrice: 2, noFx: 0 }), ['2 no price for the model']);
  assert.equal(usageText({}), 'no usage reported');
});

test('the section is open and its audit entries have words', () => {
  assert.equal(ADMIN_SECTIONS.find((s) => s.key === 'providers').phase, undefined);
  assert.equal(actionLabel('costs.rate_published'), 'Saved a provider price');
});

test('an estimate is never shown as a bill, and costs are saved only with the prices that were checked', async () => {
  const { readFileSync } = await import('node:fs');
  const read = (f) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
  const { ESTIMATE } = await import('../src/utils/adminCosts.js');
  assert.match(ESTIMATE, /estimates/); assert.match(ESTIMATE, /invoice/);
  for (const f of ['components/admin/CostMonth.js', 'pages/admin/index.js', 'components/admin/MoneyTrend.js']) {
    for (const [, label] of read(f).matchAll(/'((?:AI cost|Left after)[^']*)'/g)) assert.match(label, /estimate/, `${f}: ${label}`);
  }
  assert.equal(read('components/admin/CostMonth.js').match(/data-estimate/g).length, 2, 'on the month and on the actions');
  assert.match(read('components/admin/CostMonth.js'), /What the providers billed/);
  assert.match(read('components/admin/CostPrices.js'), /priceSet: review\.priceSet/);
});
