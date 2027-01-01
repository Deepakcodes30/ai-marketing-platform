import test from 'node:test';
import assert from 'node:assert/strict';
import { freeAccessValues, standingText, suspensionLines, paymentText, paymentDetails, HISTORY_WORDS, seesPeople, peopleText } from '../src/utils/adminCustomers.js';
import { actionLabel } from '../src/utils/admin.js';
import { businessInUrl } from '../src/utils/suspension.js';

test('free access ends at the end of the chosen day, or never', () => {
  const now = new Date('2027-01-05T12:00:00');
  assert.deepEqual(freeAccessValues({ planId: '3', until: '' }, now), { values: { planId: 3, until: null } });
  assert.equal(freeAccessValues({ planId: '3', until: '2027-01-05' }, now).values.until, new Date('2027-01-05T23:59:59').toISOString(), 'today still counts');
  assert.ok(freeAccessValues({ planId: '3', until: '2027-01-04' }, now).problems);
  assert.ok(freeAccessValues({ planId: '', until: '' }, now).problems);
});

test('a suspension says what it does not stop', () => {
  assert.equal(suspensionLines({ scheduledPosts: 0, liveCampaigns: 0 }).length, 1);
  const lines = suspensionLines({ scheduledPosts: 1, liveCampaigns: 2, paidUntil: '2027-03-01' });
  assert.equal(lines.length, 4);
  assert.match(lines[1], /1 scheduled post waits/);
  assert.match(lines[2], /2 ad campaigns keep running and spending/);
});

test('plan and payment wording', () => {
  assert.equal(standingText({ plan: null }), 'no plan');
  assert.match(standingText({ plan: 'Trial', freeAccess: { plan: 'Pro', until: null } }), /^free access to Pro, no end date$/);
  assert.equal(paymentText({ kind: 'plan', item: 'starter', months: 3 }), 'starter plan, 3 months');
  assert.equal(paymentText({ kind: 'topup', credits: 1500 }), '1,500 credits');
  assert.match(paymentDetails({ subtotalPaise: 100000, invoice: 'INV/1', refundedPaise: 11800, creditNotes: ['CN/1'] }), /₹1,000 before GST · invoice INV\/1 · ₹118 refunded \(CN\/1\)/);
});

test('every change has words in the audit log', () => {
  for (const action of Object.keys(HISTORY_WORDS)) assert.notEqual(actionLabel(action), action.replace(/[._]/g, ' '), action);
});

test('the business a request was about is read from its address', () => {
  assert.equal(businessInUrl('/organizations/12/posts'), 12);
  assert.equal(businessInUrl({ url: '/brand-profile/7' }), 7);
  for (const other of ['/organizations', '/users/me', { url: '/admin/customers/businesses/4' }, undefined]) assert.equal(businessInUrl(other), null);
});

test('a role without personal details sees counts, not people', () => {
  assert.equal(seesPeople(['customers.view']), false);
  assert.equal(seesPeople(['customers.view', 'customers.pii.view']), true);
  assert.equal(peopleText([{ role: 'owner', count: 1 }, { role: 'editor', count: 2 }]), '1 owner, 2 editors');
  assert.equal(peopleText([]), 'None');
});
