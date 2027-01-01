import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { axisFor, axisText, modesText, monthText, confirmBody } from '../src/utils/adminDashboard.js';
import { ADMIN_SECTIONS, visibleSections, actionLabel } from '../src/utils/admin.js';

const read = (p) => readFileSync(join(import.meta.dirname, '..', 'src', p), 'utf8');

test('the axis has a clean top that holds the tallest bar', () => {
  for (const max of [0.07, 1, 18.01, 999, 4001, 123456, 9999999]) {
    const { top, ticks } = axisFor(max);
    assert.ok(top >= max && top <= max * 2.6, `${max} -> ${top}`);
    assert.ok(ticks.length >= 2 && ticks.length <= 5, `${max}: ${ticks}`);
    assert.equal(ticks[ticks.length - 1], Number(top.toPrecision(12)));
  }
  assert.deepEqual(axisFor(0), { top: 1, ticks: [0] });
  assert.equal(axisText(150000), '₹1.5 L');
  assert.equal(axisText(2000), '₹2,000');
});

test('words for billing modes and months', () => {
  assert.equal(modesText({ off: 3, shadow: 0, enforce: 1 }), '1 charged · 3 not charged');
  assert.equal(monthText('2027-01'), 'Jan');
  assert.equal(monthText('2027-01', 'long'), 'January 2027');
});

test('confirming sends exactly the prices on the screen', () => {
  assert.deepEqual(confirmBody({ actions: [{ key: 'a', label: 'A', credits: 3 }], plans: [{ slug: 'pro', name: 'Pro', pricePaise: 5 }] }), { actions: { a: 3 }, plans: { pro: 5 } });
  assert.equal(actionLabel('pricing.prices_confirmed'), 'Confirmed prices');
});

test('every section is built: nothing says it is still to come', () => {
  assert.ok(ADMIN_SECTIONS.every((s) => !s.phase && !s.will));
  assert.ok(visibleSections(['system.check']).some((s) => s.key === 'checks'));
  assert.ok(!visibleSections(['customers.view']).some((s) => s.key === 'checks'));
});

test('the chart’s numbers can also be read as a table, and by keyboard', () => {
  const chart = read('components/admin/MoneyTrend.js');
  assert.match(chart, /<table/); assert.match(chart, /tabIndex=\{0\}/); assert.match(chart, /onFocus/);
});
