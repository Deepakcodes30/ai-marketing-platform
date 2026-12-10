import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const d = await import('../src/utils/disclosure.js');
const SRC = join(import.meta.dirname, '..', 'src');
const read = (p) => readFileSync(join(SRC, p), 'utf8');

describe('what counts as changed', () => {
  test('empty, missing, false and whitespace are all "not changed"', () => { assert.deepEqual(d.changedKeys({ a: '', b: undefined, c: null, d: false, e: '  ' }, ['a', 'b', 'c', 'd', 'e']), []); });
  test('a value, true, or a different default counts', () => {
    assert.deepEqual(d.changedKeys({ a: 'x', b: true, c: 'reels' }, ['a', 'b', 'c'], { c: 'tiktok' }), ['a', 'b', 'c']);
    assert.deepEqual(d.changedKeys({ c: 'reels' }, ['c'], { c: 'reels' }), []);
  });
  test('arrays compare as sets, in any order', () => { assert.deepEqual(d.changedKeys({ p: ['b', 'a'] }, ['p'], { p: ['a', 'b'] }), []); assert.deepEqual(d.changedKeys({ p: ['a'] }, ['p'], { p: ['a', 'b'] }), ['p']); });
  test('label is empty for none and counts otherwise', () => { assert.equal(d.changedLabel(0), ''); assert.equal(d.changedLabel(2), '2 changed'); });
  test('content: only fields that exist for the type are counted', () => {
    const base = { type: 'video', scriptType: 'reels', voiceover: false, hookStyle: 'Question', cta: 'Buy', pillarName: '' };
    assert.deepEqual(d.contentAdvancedChanged(base), []); // hook style and CTA are not video fields
    assert.deepEqual(d.contentAdvancedChanged({ ...base, voiceover: true, scriptType: 'tiktok' }), ['scriptType', 'voiceover']);
    assert.deepEqual(d.contentAdvancedChanged({ type: 'post', tone: 'Bold', hookStyle: 'Question' }), ['tone', 'hookStyle']);
    assert.deepEqual(d.contentAdvancedChanged({ type: '' }), []); assert.deepEqual(d.contentAdvancedChanged(undefined), []);
  });
  test('campaign extras: default end date and no special category is unchanged', () => {
    assert.deepEqual(d.campaignExtrasChanged({ endDate: '2026-10-23', special: 'NONE' }, '2026-10-23'), []);
    assert.deepEqual(d.campaignExtrasChanged({ endDate: '2026-11-01', special: 'HOUSING' }, '2026-10-23'), ['endDate', 'special']);
  });
});

describe('the shared control and where it is used', () => {
  const adv = read('components/common/Advanced.js');
  test('it is closed by default, accessible, and keeps values (children are the parent’s own state)', () => {
    assert.match(adv, /useState\(false\)/); assert.match(adv, /aria-expanded/); assert.match(adv, /aria-controls/); assert.match(adv, /forceOpen/); assert.match(adv, /data-changed/);
  });
  test('Create Content and Create campaign both use it, so there is one pattern', () => {
    const c = read('components/content/create/DetailsStep.js'); const k = read('pages/ads/create.js');
    assert.match(c, /<Advanced changed=\{contentAdvancedChanged\(form\)\.length\}>/); assert.ok(!/setAdvanced/.test(c));
    assert.match(k, /<Advanced id="more-options" label="More options"/); assert.match(k, /campaignExtrasChanged/);
  });
  test('nothing was removed from Create Content’s advanced options', () => {
    const c = read('components/content/create/DetailsStep.js');
    for (const l of ['Platform', 'Content pillar', 'Audience segment', 'Tone', 'Hook style', 'Call to action', 'Style of carousel', 'Continuous AI background', 'Video type', 'Add a voiceover', 'Product']) assert.ok(c.includes(l), l);
  });
  test('nothing was removed from Create campaign’s extras, and a bad end date reopens them', () => {
    const k = read('pages/ads/create.js'); for (const l of ['id="endDate"', 'id="special"', 'Run until', 'Special ad category']) assert.ok(k.includes(l), l); assert.match(k, /forceOpen=\{Boolean\(message\) && \/end date\/i\.test\(message\)\}/);
  });
});
