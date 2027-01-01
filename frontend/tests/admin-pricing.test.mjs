import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const p = await import('../src/utils/adminPricing.js');
const b = await import('../src/utils/billing.js');
const SRC = join(import.meta.dirname, '..', 'src');
const read = (f) => readFileSync(join(SRC, f), 'utf8');

const values = { onSale: true, pricePaise: 99900, monthlyCredits: 300, trialDays: null, terms: [1, 3, 6, 12].map((months) => ({ months, discountPercent: 0 })), limits: { seats: 2, adAccounts: 2, workspaces: 1, productImport: null }, features: ['b', 'a'] };

describe('a plan as a form and back', () => {
  test('nothing edited gives back the same values', () => {
    const r = p.valuesFromForm(p.formFromValues(values));
    assert.deepEqual(r.values, { ...values, features: ['a', 'b'] });
  });
  test('rupees, discounts and empty limits', () => {
    const form = p.formFromValues(values);
    form.price = '1299.50'; form.terms[3].offered = false; form.terms[12].discount = '20'; form.limits.seats = '';
    const r = p.valuesFromForm(form).values;
    assert.deepEqual([r.pricePaise, r.limits.seats, r.terms], [129950, null, [{ months: 1, discountPercent: 0 }, { months: 6, discountPercent: 0 }, { months: 12, discountPercent: 20 }]]);
  });
  test('what cannot be sent is explained', () => {
    const form = p.formFromValues(values);
    form.price = '12.345'; form.monthlyCredits = '0'; form.limits.seats = '-1'; for (const m of p.BILLING_MONTHS) form.terms[m].offered = false;
    assert.equal(p.valuesFromForm(form).problems.length, 4);
  });
  test('the time is sent as a moment and must be ahead', () => {
    assert.deepEqual(p.effectiveFrom('now', ''), { effectiveAt: null });
    assert.ok(p.effectiveFrom('later', '2000-01-01T10:00').problem);
    assert.ok(p.effectiveFrom('later', '').problem);
    assert.match(p.effectiveFrom('later', '2099-01-01T10:00').effectiveAt, /^2099-01-01T|^2098-12-31T/);
  });
});

describe('what customers are offered', () => {
  const plan = { pricePaise: 100000, terms: [{ months: 1, discountPercent: 0, subtotalPaise: 100000 }, { months: 12, discountPercent: 10, subtotalPaise: 1080000 }] };
  test('only the periods a plan is sold for, at the server\'s figure', () => {
    assert.equal(b.planTerm(plan, 3), null);
    assert.equal(b.planTerm(plan, 12).subtotalPaise, 1080000);
    assert.deepEqual(b.offeredTerms([plan]), [1, 12]);
    assert.deepEqual(b.offeredTerms([plan, { pricePaise: 5 }]), [1, 3, 6, 12]);
    assert.equal(b.planTerm({ pricePaise: 500 }, 3).subtotalPaise, 1500);
  });
});

describe('the screen', () => {
  test('a change is previewed, then confirmed with a reason and the password', () => {
    const s = read('components/admin/PlanEditor.js');
    for (const k of ['useAdminPlanPreviewMutation', 'useAdminPlanPublishMutation', 'change-preview', 'expectedVersionId', 'reason', 'current-password']) assert.ok(s.includes(k), k);
  });
  test('only roles that may publish are offered edit and cancel, and a plan with no features is flagged', () => {
    const s = read('pages/admin/pricing.js');
    for (const k of ['pricing.publish', 'canPublish &&', 'data-no-features', 'protection-off']) assert.ok(s.includes(k), k);
  });
});
