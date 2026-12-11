import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const c = await import('../src/utils/calendarPost.js');
const SRC = join(import.meta.dirname, '..', 'src');
const read = (p) => readFileSync(join(SRC, p), 'utf8');
const entry = (o = {}) => ({ id: 1, platform: 'Facebook', hook: 'Rain is coming.', contentConcept: 'Show the range.', cta: 'Shop now', hashtags: ['#a', '#b'], ...o });

describe('what the calendar offers for an entry', () => {
  test('open, already posted, or part of a batch', () => {
    assert.equal(c.postStateOf(entry()), 'open');
    assert.equal(c.postStateOf(entry({ posts: [] })), 'open');
    assert.equal(c.postStateOf(entry({ posts: [{ id: 3, status: 'draft' }] })), 'posted');
    assert.equal(c.postStateOf(entry({ batchItem: { id: 9 }, posts: [{ id: 3 }] })), 'batch');
    assert.equal(c.postStateOf(null), 'open');
  });
  test('only connected accounts on the entry\'s platform, whatever the case', () => {
    const accounts = [{ id: 1, platform: 'facebook', status: 'connected' }, { id: 2, platform: 'facebook', status: 'revoked' }, { id: 3, platform: 'instagram', status: 'connected' }];
    assert.deepEqual(c.accountsForEntry(accounts, entry()).map((a) => a.id), [1]);
    assert.deepEqual(c.accountsForEntry(accounts, entry({ platform: ' INSTAGRAM ' })).map((a) => a.id), [3]);
    assert.deepEqual(c.accountsForEntry(accounts, entry({ platform: 'tiktok' })), []);
    assert.deepEqual(c.accountsForEntry(null, entry()), []);
  });
  test('the draft text is the plan\'s own, in the order the server writes it', () => {
    assert.equal(c.draftCaption(entry()), 'Rain is coming.\n\nShow the range.\n\nShop now\n\n#a #b');
    assert.equal(c.draftCaption(entry({ hook: '', cta: null, hashtags: [] })), 'Show the range.');
    assert.equal(c.draftCaption(null), '');
  });
  test('Instagram needs a picture unless the entry has one', () => {
    assert.equal(c.needsPicture(entry({ platform: 'instagram' })), true);
    assert.equal(c.needsPicture(entry({ platform: 'instagram', creativeId: 4 })), false);
    assert.equal(c.needsPicture(entry({ platform: 'Instagram', creative: { imageUrl: 'x' } })), false);
    assert.equal(c.needsPicture(entry({ platform: 'facebook' })), false);
  });
  test('what stops the button, in words', () => {
    assert.match(c.checkMake({ entry: entry(), accountId: '' }), /Choose the account/);
    assert.match(c.checkMake({ entry: entry({ platform: 'instagram' }), accountId: '1', files: [] }), /Instagram needs a picture/);
    assert.equal(c.checkMake({ entry: entry({ platform: 'instagram' }), accountId: '1', files: [{}] }), '');
    assert.equal(c.checkMake({ entry: entry(), accountId: '1' }), '');
    assert.match(c.checkMake({ entry: { id: 1, platform: 'facebook' }, accountId: '1' }), /no text or picture/);
  });
  test('post labels', () => { assert.equal(c.postLabel({ status: 'scheduled' }), 'Scheduled'); assert.equal(c.postLabel(null), 'Draft'); });
});

describe('the calendar entry window uses it', () => {
  test('the panel is mounted in the entry detail and sends to the from-calendar route', () => {
    assert.match(read('pages/content-calendar/index.js'), /<EntryPostPanel entry=\{entry\}/);
    assert.match(read('store/api/socialPostApi.js'), /social-posts\/from-calendar\/\$\{entryId\}/);
    assert.match(read('store/api/socialPostApi.js'), /createSocialPostFromCalendar[\s\S]*invalidatesTags: \['SocialPost', 'CalendarEntry'/);
    assert.match(read('components/calendar/EntryPostPanel.js'), /role|viewer/);
  });
});
