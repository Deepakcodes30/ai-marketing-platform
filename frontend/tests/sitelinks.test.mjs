import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const t = await import('../src/utils/sitelinks.js');
const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
const row = (over = {}) => ({ linkText: 'About Us', description1: '', description2: '', finalUrl: 'https://shop.example.com/pages/about-us', ...over });

describe("checking one sitelink as it is typed (Google's limits, the same as the server)", () => {
  test('a good one passes, with or without descriptions', () => {
    assert.equal(t.checkSitelink(row()), '');
    assert.equal(t.checkSitelink(row({ description1: 'Learn who we are', description2: 'and what we do' })), '');
    assert.equal(t.checkSitelink(row({ linkText: 'x'.repeat(25), description1: 'a'.repeat(35), description2: 'b'.repeat(35) })), '');
  });
  test('each rule is explained in its own words', () => {
    assert.match(t.checkSitelink(row({ linkText: '  ' })), /Write the words/);
    assert.match(t.checkSitelink(row({ linkText: 'x'.repeat(26) })), /26 characters; Google allows up to 25/);
    assert.match(t.checkSitelink(row({ description1: 'only one line' })), /both description lines or neither/);
    assert.match(t.checkSitelink(row({ description2: 'only the second' })), /both description lines or neither/);
    assert.match(t.checkSitelink(row({ description1: 'a'.repeat(36), description2: 'b' })), /up to 35 characters/);
    assert.match(t.checkSitelink(row({ linkText: 'Sale!' })), /exclamation/);
    assert.match(t.checkSitelink(row({ finalUrl: '' })), /Choose the page/);
    assert.match(t.checkSitelink(row({ finalUrl: 'javascript:alert(1)' })), /http/);
    assert.match(t.checkSitelink(row({ finalUrl: 'http://localhost:3000/x' })), /own computer/);
    assert.match(t.checkSitelink(row({ finalUrl: 'https://a b.com' })), /space/);
  });
  test('spaces around and inside the words do not count', () => {
    assert.equal(t.checkSitelink(row({ linkText: `  ${'y'.repeat(24)}   ` })), '');
    assert.equal(t.checkSitelink(row({ linkText: 'About     Us' })), '');
  });
});

describe('the list as a whole', () => {
  const many = (n) => Array.from({ length: n }, (_, i) => row({ linkText: `Link ${i}`, finalUrl: `https://shop.example.com/p${i}` }));
  test('up to six is fine, seven is not', () => { assert.equal(t.listProblem(many(6)), ''); assert.match(t.listProblem(many(7)), /at most 6/); assert.equal(t.listProblem([]), ''); assert.equal(t.listProblem(null), ''); });
  test('the same words twice, or the same page twice (www and a trailing slash do not make it different)', () => {
    assert.match(t.listProblem([row({ linkText: 'Shop' }), row({ linkText: 'shop', finalUrl: 'https://shop.example.com/b' })]), /used twice/);
    assert.match(t.listProblem([row({ linkText: 'One', finalUrl: 'https://shop.example.com/a' }), row({ linkText: 'Two', finalUrl: 'https://www.shop.example.com/a/' })]), /same page/);
  });
});

describe('what is sent to the server', () => {
  test('words are trimmed, both description lines or neither, the page gets https, the kind is kept', () => {
    const [a, b, c] = t.toPayload([
      row({ linkText: '  About  Us ', description1: ' Learn who we are ', description2: ' and what we do ', kind: 'about' }),
      row({ description1: 'only one', description2: '' }),
      row({ finalUrl: 'shop.example.com/pages/contact', linkText: 'Contact' }),
    ]);
    assert.deepEqual(a, { linkText: 'About Us', description1: 'Learn who we are', description2: 'and what we do', finalUrl: 'https://shop.example.com/pages/about-us', kind: 'about' });
    assert.equal(b.description1, null); assert.equal(b.description2, null); assert.equal(b.kind, 'custom');
    assert.equal(c.finalUrl, 'https://shop.example.com/pages/contact');
    assert.deepEqual(t.toPayload(null), []);
  });
});

describe('saying what there is', () => {
  test('the summary line says when Google would show none', () => {
    assert.equal(t.summaryLine([]), 'No sitelinks yet');
    assert.match(t.summaryLine([row()]), /1 sitelink - Google shows none until there are at least 2/);
    assert.equal(t.summaryLine([row(), row()]), '2 sitelinks');
  });
  test('kinds have plain labels and an unknown one is "Your own"', () => { assert.equal(t.kindLabel('collection'), 'Category'); assert.equal(t.kindLabel('whatever'), 'Your own'); assert.equal(t.kindLabel(undefined), 'Your own'); });
  test('after approval: all added, a problem, or nothing to say', () => {
    assert.deepEqual(t.outcomeNote({ wanted: 4, created: 4, error: null }), { tone: 'ok', text: 'All 4 sitelinks were added to the campaign.' });
    assert.equal(t.outcomeNote({ wanted: 1, created: 1, error: null }).text, 'The sitelink was added to the campaign.');
    const bad = t.outcomeNote({ wanted: 4, created: 0, error: 'Google did not accept the sitelinks: bad url' });
    assert.equal(bad.tone, 'warn'); assert.match(bad.text, /Google did not accept.*The campaign itself was created/);
    assert.equal(t.outcomeNote(null), null); assert.equal(t.outcomeNote({ wanted: 4, created: 2, error: null }), null);
  });
  test('a blank row has every field', () => assert.deepEqual(Object.keys(t.blankRow()).sort(), ['description1', 'description2', 'finalUrl', 'kind', 'linkText']));
});

describe('the panel on a Search draft', () => {
  const panel = read('../src/components/ads/Sitelinks.js');
  const builder = read('../src/components/ads/panels/CampaignBuilderPanel.js');
  test('it is shown on the Google draft card, for the person who may change links', () => { assert.match(builder, /<SitelinksPanel draft=\{draft\} organizationId=\{organizationId\} canChange=\{canChangeLinks\} \/>/); });
  test('only Search drafts show it, and only a draft still waiting can be edited', () => {
    assert.match(panel, /advertisingChannelType !== 'SEARCH'\) return null/);
    assert.match(panel, /const editable = draft\.status === 'draft' && canChange/);
  });
  test('saving is switched off while anything is wrong, and the server message is shown', () => {
    assert.match(panel, /disabled=\{saving \|\| blocked\}/);
    assert.match(panel, /<FormError message=\{saveError/);
  });
  test('a draft change refreshes the review (the same tag the review reads)', () => {
    const api = read('../src/store/api/googleCampaignBuilderApi.js');
    assert.match(api, /updateGoogleSitelinks[\s\S]{0,400}invalidatesTags: \['GoogleCampaignDraft', 'HomeSummary'\]/);
    assert.match(api, /getGoogleCampaignReview[\s\S]{0,300}providesTags: \['GoogleCampaignDraft'\]/);
  });
});
