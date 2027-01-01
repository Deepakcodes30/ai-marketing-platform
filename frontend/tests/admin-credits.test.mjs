import test from 'node:test';
import assert from 'node:assert/strict';
import { actionForm, actionValues, packForm, packValues, rulesForm, rulesValues, adjustmentBody, costLabel, packLabel, versionLabel, newRequestKey, CREDIT_TABS } from '../src/utils/adminCredits.js';

test('an action cost: charged needs a whole number; free keeps a harmless one', () => {
  assert.deepEqual(actionValues(actionForm({ charged: true, credits: 10 })), { values: { charged: true, credits: 10 } });
  assert.deepEqual(actionValues({ charged: false, credits: '' }), { values: { charged: false, credits: 1 } });
  for (const bad of ['0', '', '1.5', '-2', '100001']) assert.ok(actionValues({ charged: true, credits: bad }).problems, bad);
  assert.equal(costLabel({ charged: true, credits: 1 }), '1 credit');
  assert.equal(costLabel({ charged: false, credits: 5 }), 'Free');
});

test('a pack: rupees become paise, and both numbers are required', () => {
  assert.deepEqual(packValues(packForm({ onSale: true, credits: 100, pricePaise: 39900 })), { values: { onSale: true, credits: 100, pricePaise: 39900 } });
  assert.deepEqual(packValues({ onSale: false, credits: '50', price: '199.50' }), { values: { onSale: false, credits: 50, pricePaise: 19950 } });
  assert.equal(packValues(packForm(null)).problems.length, 2);
  assert.ok(packValues({ onSale: true, credits: '10', price: '0.5' }).problems);
  assert.match(packLabel({ onSale: false, credits: 100, pricePaise: 39900 }), /100 credits for ₹399 \+ GST, off sale/);
});

test('credit rules stay within what the server accepts', () => {
  const build = rulesValues({ slideRegenerations: 'Free remakes' });
  const now = { topupValidDays: 365, refundValidDays: 7, slideRegenerations: 2 };
  assert.deepEqual(build(rulesForm(now)), { values: now });
  assert.deepEqual(build({ ...rulesForm(now), slideRegenerations: '11' }).problems, ['Free remakes: enter a whole number from 0 to 10.']);
  assert.match(versionLabel('policy', now), /365 days/);
});

test('a correction respects the role limit, and only an addition has an expiry', () => {
  assert.deepEqual(adjustmentBody({ direction: 'add', amount: '40', expiresInDays: '' }), { body: { direction: 'add', amount: 40, expiresInDays: null } });
  assert.deepEqual(adjustmentBody({ direction: 'remove', amount: '40', expiresInDays: '365' }), { body: { direction: 'remove', amount: 40 } });
  assert.match(adjustmentBody({ direction: 'add', amount: '101', expiresInDays: '30' }, 100).problems[0], /at most 100/);
  assert.ok(adjustmentBody({ direction: 'add', amount: '100', expiresInDays: '30' }, 100).body);
  assert.ok(adjustmentBody({ direction: 'add', amount: '', expiresInDays: '0' }).problems.length === 2);
});

test('each form submission gets its own name that the server accepts', () => {
  const a = newRequestKey();
  assert.match(a, /^[A-Za-z0-9-]{8,80}$/);
  assert.notEqual(a, newRequestKey());
  assert.equal(CREDIT_TABS.length, 5);
});
