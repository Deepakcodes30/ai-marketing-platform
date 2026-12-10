import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const v = await import('../src/utils/brandVoice.js');
const SRC = join(import.meta.dirname, '..', 'src');
const read = (p) => readFileSync(join(SRC, p), 'utf8');

const OLD = { wordsToUse: ['handmade'], wordsToAvoid: ['cheap', 'Discount'], neverRules: ['Never promise next-day delivery', 'discount'], sentenceStyle: 'Short', emotionalTone: 'Warm', formattingRules: ['No emoji'], alwaysRules: ['Mention care'] };

describe('the voice state', () => {
  test('no voice, a draft the platform wrote, and an approved voice', () => {
    assert.equal(v.voiceState(null), 'none'); assert.equal(v.voiceState(undefined), 'none');
    assert.equal(v.voiceState({ status: 'draft' }), 'draft'); assert.equal(v.voiceState({ status: 'approved' }), 'approved');
    assert.equal(v.voiceState({}), 'approved', 'a voice saved before drafts existed counts as approved');
  });
});

describe('tones', () => {
  test('tap to add, tap again to remove, a fourth is ignored', () => {
    let t = [];
    for (const x of ['Warm', 'Bold', 'Calm']) t = v.toggleTone(t, x);
    assert.deepEqual(t, ['Warm', 'Bold', 'Calm']);
    assert.deepEqual(v.toggleTone(t, 'Witty'), ['Warm', 'Bold', 'Calm']);
    assert.deepEqual(v.toggleTone(t, 'Bold'), ['Warm', 'Calm']);
  });
  test('the preset list matches the server list, so nothing the screen offers is rejected', () => {
    const server = readFileSync(join(import.meta.dirname, '..', '..', 'backend', 'src', 'services', 'brandVoiceTones.js'), 'utf8');
    const list = server.match(/const TONES = \[([^\]]+)\]/)[1].split(',').map((s) => s.trim().replace(/'/g, ''));
    assert.deepEqual(v.TONES, list); assert.equal(v.MAX_TONES, Number(server.match(/MAX_TONES = (\d+)/)[1]));
  });
});

describe('one "Never say" list', () => {
  test('the two stored lists are shown as one, with repeats (any capitalisation) removed', () => {
    assert.deepEqual(v.neverList(OLD), ['cheap', 'Discount', 'Never promise next-day delivery']);
    assert.deepEqual(v.neverList(null), []);
  });
  test('saving puts each item back where it came from; new ones are words to avoid', () => {
    const merged = ['cheap', 'Never promise next-day delivery', 'brand new phrase'];
    assert.deepEqual(v.splitNever(merged, OLD), { neverRules: ['Never promise next-day delivery'], wordsToAvoid: ['cheap', 'brand new phrase'] });
  });
  test('removing an item removes it from both lists', () => {
    assert.deepEqual(v.splitNever([], OLD), { neverRules: [], wordsToAvoid: [] });
  });
  test('a voice with no history keeps everything as words to avoid', () => { assert.deepEqual(v.splitNever(['a', 'b'], null), { neverRules: [], wordsToAvoid: ['a', 'b'] }); });
});

describe('what the screen sends', () => {
  test('an old voice loads and saves back unchanged (apart from being approved)', () => {
    const body = v.saveBody(v.formFromProfile(OLD), OLD);
    assert.deepEqual(body.wordsToUse, ['handmade']); assert.equal(body.sentenceStyle, 'Short'); assert.deepEqual(body.alwaysRules, ['Mention care']);
    assert.deepEqual(body.neverRules, ['Discount', 'Never promise next-day delivery'], 'a word listed in both lists is kept once'); assert.deepEqual(body.wordsToAvoid, ['cheap']);
    assert.equal(body.status, 'approved'); assert.deepEqual(body.tones, []);
  });
  test('never sends the origin or the suggestion log, an unknown tone, or more than three tones', () => {
    const body = v.saveBody({ ...v.formFromProfile(OLD), tones: ['Warm', 'Nope', 'Bold', 'Calm', 'Witty'] }, OLD);
    assert.deepEqual(body.tones, ['Warm', 'Bold', 'Calm']); assert.equal('source' in body, false); assert.equal('suggestionLog' in body, false);
  });
  test('the samples box needs a real sample before it can be used', () => { assert.equal(v.samplesReady(''), false); assert.equal(v.samplesReady('too short'), false); assert.equal(v.samplesReady('Monday mood: coffee first, plans later'), true); });
});

describe('the panel', () => {
  const panel = read('components/settings/panels/BrandVoicePanel.js');
  test('three things up front; the rest is behind Fine-tune; no browser confirm', () => {
    assert.match(panel, /id="voice-tones"/); assert.match(panel, /id="voice-never"/); assert.match(panel, /id="voice-samples"/); assert.match(panel, /<Advanced id="voice-finetune"/);
    assert.doesNotMatch(panel, /window\.confirm/);
    const outside = panel.slice(0, panel.indexOf('<Advanced')); const inside = panel.slice(panel.indexOf('<Advanced'));
    for (const f of ['sentenceStyle', 'emotionalTone', 'formattingRules', 'alwaysRules', 'wordsToUse']) { assert.ok(!outside.includes(`form.${f}`), `${f} is not shown up front`); assert.ok(inside.includes(`form.${f}`), `${f} is in Fine-tune`); }
  });
  test('a draft has a one-click approval, and an empty state has a one-click create', () => {
    assert.match(panel, /id="approve-voice"/); assert.match(panel, /id="create-voice"/); assert.match(panel, /voiceState\(profile\)/);
  });
  test('suggestions can be added or skipped', () => { assert.match(panel, /useApplyVoiceSuggestionMutation/); assert.match(panel, /useDismissVoiceSuggestionMutation/); assert.match(panel, /data-suggestion-add/); assert.match(panel, /data-suggestion-skip/); });
  test('the api has the new endpoints and tags', () => {
    const api = read('store/api/brandVoiceApi.js');
    for (const n of ['getVoiceSuggestions', 'applyVoiceSuggestion', 'dismissVoiceSuggestion']) assert.match(api, new RegExp(n));
    assert.match(read('store/api/baseApi.js'), /'BrandVoiceSuggestions'/);
  });
});
