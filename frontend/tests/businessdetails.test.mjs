import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const d = await import('../src/utils/businessDetails.js');
const SRC = join(import.meta.dirname, '..', 'src');
const read = (p) => readFileSync(join(SRC, p), 'utf8');
const org = { id: 1, name: 'Acme Bags', website: 'acme.com', industry: 'Retail', businessType: 'Online store', country: 'India', currency: 'INR', businessStage: 'Growing', description: 'We sell leather bags online.', targetMarket: null, role: 'owner' };

describe('editing business details', () => {
  test('only an owner or admin may edit', () => { assert.equal(d.canEditDetails('owner'), true); assert.equal(d.canEditDetails('Admin'), true); assert.equal(d.canEditDetails('editor'), false); assert.equal(d.canEditDetails('viewer'), false); assert.equal(d.canEditDetails(null), false); });
  test('the form starts from what is saved, with no nulls', () => { const f = d.formFrom(org); assert.equal(f.name, 'Acme Bags'); assert.equal(f.targetMarket, ''); assert.deepEqual(Object.keys(f).sort(), [...d.DETAIL_FIELDS].sort()); assert.equal(d.formFrom(null).name, ''); });
  test('nothing changed means nothing to send', () => assert.deepEqual(d.changesOf(d.formFrom(org), org), {}));
  test('only the changed fields are sent, trimmed', () => {
    const f = { ...d.formFrom(org), name: '  Acme Luggage ', currency: 'USD' };
    assert.deepEqual(d.changesOf(f, org), { name: 'Acme Luggage', currency: 'USD' });
  });
  test('a field can be cleared (website, target market)', () => { assert.deepEqual(d.changesOf({ ...d.formFrom(org), website: '' }, org), { website: '' }); assert.deepEqual(d.changesOf({ ...d.formFrom({ ...org, targetMarket: 'Students' }), targetMarket: '' }, { ...org, targetMarket: 'Students' }), { targetMarket: '' }); });
  test('a short saved description is not re-checked until it is touched', () => { const short = { ...org, description: 'Bags' }; assert.deepEqual(d.problemsOf(d.changesOf({ ...d.formFrom(short), name: 'New' }, short)), {}); assert.ok(d.problemsOf({ description: 'Bags' }).description); });
  test('problems match the server rules', () => {
    assert.ok(d.problemsOf({ name: 'A' }).name); assert.deepEqual(d.problemsOf({ name: 'Ab' }), {}); assert.ok(d.problemsOf({ name: 'x'.repeat(151) }).name);
    assert.ok(d.problemsOf({ description: 'x'.repeat(2001) }).description); assert.ok(d.problemsOf({ targetMarket: 'x'.repeat(1001) }).targetMarket); assert.ok(d.problemsOf({ industry: '' }).industry); assert.deepEqual(d.problemsOf({ website: '' }), {});
  });
  test('a saved value missing from the list of choices is still shown', () => { assert.deepEqual(d.withCurrent(['A', 'B'], 'C'), ['C', 'A', 'B']); assert.deepEqual(d.withCurrent(['A'], 'A'), ['A']); assert.deepEqual(d.withCurrent(undefined, ''), []); });
  test('changing currency or country raises the "not converted" note', () => { assert.equal(d.moneyChanged({ currency: 'USD' }), true); assert.equal(d.moneyChanged({ country: 'UK' }), true); assert.equal(d.moneyChanged({ name: 'x' }), false); });
});

describe('the Workspace page uses it', () => {
  test('Edit details opens the form, for owners and admins only, and a saved notice shows', () => {
    const p = read('pages/settings/workspace.js'); assert.match(p, /BusinessDetailsForm/); assert.match(p, /canEditDetails\(organization\.role\)/); assert.match(p, /id="edit-details"/); assert.match(p, /id="details-saved"/); assert.match(p, /Only an owner or admin/);
    const f = read('components/settings/BusinessDetailsForm.js'); assert.match(f, /useUpdateOrganizationMutation/); assert.match(f, /changesOf\(form, organization\)/); assert.match(f, /problemsOf\(changes\)/); assert.match(f, /id="money-note"/); assert.match(f, /useGetOrganizationOptionsQuery/);
  });
});
