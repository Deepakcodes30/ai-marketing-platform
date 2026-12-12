import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const t = await import('../src/utils/metaBidding.js');
const { checkLink } = await import('../src/utils/destinationLink.js');
const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');

describe('which ways to bid a campaign is offered', () => {
  test('sales campaigns get all four, traffic and leads three, reach and engagement only highest volume', () => {
    assert.deepEqual(t.strategiesFor('OUTCOME_SALES'), ['HIGHEST_VOLUME', 'COST_TARGET', 'RETURN_TARGET', 'BID_CAP']);
    assert.deepEqual(t.strategiesFor('OUTCOME_TRAFFIC'), ['HIGHEST_VOLUME', 'COST_TARGET', 'BID_CAP']);
    assert.deepEqual(t.strategiesFor('OUTCOME_LEADS'), ['HIGHEST_VOLUME', 'COST_TARGET', 'BID_CAP']);
    for (const o of ['OUTCOME_AWARENESS', 'OUTCOME_ENGAGEMENT']) assert.deepEqual(t.strategiesFor(o), ['HIGHEST_VOLUME']);
  });
  test('a conversion window is only for sales and leads', () => {
    assert.equal(t.hasConversionGoal('OUTCOME_SALES'), true); assert.equal(t.hasConversionGoal('OUTCOME_LEADS'), true); assert.equal(t.hasConversionGoal('OUTCOME_TRAFFIC'), false);
  });
});

describe('checking a bidding choice as it is typed', () => {
  test('highest volume needs nothing; the others need their number', () => {
    assert.equal(t.checkBidding({ strategy: 'HIGHEST_VOLUME' }), '');
    assert.equal(t.checkBidding({ strategy: 'COST_TARGET', amount: '40' }), '');
    assert.equal(t.checkBidding({ strategy: 'RETURN_TARGET', floor: '2.5' }), '');
    assert.match(t.checkBidding({ strategy: 'COST_TARGET', amount: '', currency: 'INR' }), /cost per result you are aiming for, in INR/);
    assert.match(t.checkBidding({ strategy: 'BID_CAP', amount: '0' }), /most you would bid/);
    assert.match(t.checkBidding({ strategy: 'COST_TARGET', amount: 'abc' }), /Enter the cost/);
    assert.match(t.checkBidding({ strategy: 'COST_TARGET', amount: '2000000' }), /too large/);
    assert.match(t.checkBidding({ strategy: 'RETURN_TARGET', floor: '0' }), /between 0.1 and 100/);
    assert.match(t.checkBidding({ strategy: 'RETURN_TARGET', floor: '' }), /between 0.1 and 100/);
  });
  test('the one-line summary says what the campaign does', () => {
    assert.match(t.summaryLine({}), /Highest volume/);
    assert.equal(t.summaryLine({ bidStrategy: 'COST_TARGET', bidAmount: '2.20', currency: 'INR' }), 'Cost target: about 2.2 INR per result');
    assert.equal(t.summaryLine({ bidStrategy: 'BID_CAP', bidAmount: 3, currency: 'USD' }), 'Bid cap: never more than 3 USD per auction');
    assert.equal(t.summaryLine({ bidStrategy: 'RETURN_TARGET', roasFloor: '3.20' }), 'Return target: at least 3.2x what is spent');
  });
  test('the same languages and windows as the server', () => {
    assert.equal(t.LANGUAGES.length, 20); assert.equal(t.MAX_LANGUAGES, 5);
    assert.deepEqual(t.WINDOW_ORDER, ['DEFAULT', 'ONE_DAY_CLICK', 'SEVEN_DAY_CLICK', 'SEVEN_DAY_CLICK_ONE_DAY_VIEW']);
  });
});

describe('carousel card links as they are typed', () => {
  test('blank cards are fine; the first bad card is named', () => {
    assert.deepEqual(t.checkCardLinks(['', 'shop.com/p/1', ''], checkLink), { index: -1, problem: '' });
    const bad = t.checkCardLinks(['', 'javascript:alert(1)', 'a b'], checkLink);
    assert.equal(bad.index, 1); assert.match(bad.problem, /^Card 2: /);
  });
});

describe('the screens', () => {
  const api = read('../src/store/api/campaignBuilderApi.js');
  test('the endpoints are the ones the server has, and drafts refresh afterwards', () => {
    assert.match(api, /campaign-drafts\/\$\{draftId\}\/bidding/); assert.match(api, /campaign-drafts\/ads\/\$\{adId\}\/card-links/);
    assert.match(api, /updateDraftBidding[\s\S]*?invalidatesTags: \['CampaignDraft', 'HomeSummary'\]/); assert.match(api, /updateDraftCardLinks[\s\S]*?invalidatesTags: \['CampaignDraft', 'HomeSummary'\]/);
  });
  test('the Meta draft card shows the bidding panel and each carousel ad shows its cards', () => {
    const panel = read('../src/components/ads/panels/CampaignBuilderPanel.js');
    assert.match(panel, /<MetaBiddingPanel draft=\{draft\} organizationId=\{organizationId\} canChange=\{canChangeLinks\}/); assert.match(panel, /<CardLinks ad=\{ad\}/);
  });
  test('editing is only offered on a draft that can still change, and a special category cannot choose languages', () => {
    const c = read('../src/components/ads/MetaBidding.js');
    assert.match(c, /draft\.status === 'draft' && canChange/); assert.match(c, /special\s*\?/); assert.match(c, /ad\.creativeSourceType !== 'carousel'/);
  });
});

describe('a link is only clickable when it is a web address', () => {
  test('http and https are; anything else stays plain text', async () => {
    const { safeHref } = await import('../src/utils/destinationLink.js');
    assert.equal(safeHref('https://shop.example.com/p/1'), 'https://shop.example.com/p/1'); assert.equal(safeHref('HTTP://shop.example.com'), 'HTTP://shop.example.com');
    for (const bad of ['javascript:alert(1)', 'data:text/html,x', 'ftp://x', '//evil.example', '', null, undefined]) assert.equal(safeHref(bad), undefined, String(bad));
  });
  test('every link shown on the draft screens goes through it', () => {
    for (const f of ['DestinationLink', 'Sitelinks', 'MetaBidding']) assert.match(read(`../src/components/ads/${f}.js`), /href=\{safeHref\(/, f);
  });
});
