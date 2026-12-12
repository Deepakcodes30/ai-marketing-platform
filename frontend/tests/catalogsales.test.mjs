import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const t = await import('../src/utils/catalogSales.js');
const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');

describe('what a campaign promotes, in one line', () => {
  test('a Meta sales campaign with and without a catalog', () => {
    assert.match(t.catalogLine({}), /your own pictures, not a product catalog/);
    assert.equal(t.catalogLine({ catalogId: 'c1', catalogName: 'Shop catalog', productSetName: 'Bags' }), 'Catalog ads: shows people products from "Bags" in your catalog "Shop catalog".');
    assert.match(t.catalogLine({ catalogId: 'c1' }), /a product set in your catalog "c1"/);
  });
  test('a Performance Max campaign with and without a Merchant Center', () => {
    assert.equal(t.retailLine({}), 'Not connected to a product feed.');
    assert.equal(t.retailLine({ merchantId: '5551234' }), 'Product ads: advertises the products of your Merchant Center (account 5551234).');
    assert.equal(t.retailLine({ merchantId: '5551234', merchantName: 'Roam Bags', feedLabel: 'IN' }), 'Product ads: advertises the products of your Merchant Center "Roam Bags" (account 5551234), feed IN.');
  });
  test('only a sales campaign outside a Special Ad Category can use a catalog', () => {
    assert.equal(t.canUseCatalog({ objective: 'OUTCOME_SALES', specialAdCategory: 'NONE' }), true);
    assert.equal(t.canUseCatalog({ objective: 'OUTCOME_SALES' }), true);
    assert.equal(t.canUseCatalog({ objective: 'OUTCOME_TRAFFIC', specialAdCategory: 'NONE' }), false);
    assert.equal(t.canUseCatalog({ objective: 'OUTCOME_SALES', specialAdCategory: 'HOUSING' }), false);
    assert.equal(t.canUseCatalog(null), false);
  });
});

describe('a feed label, as it is typed', () => {
  test('empty is fine; letters, numbers, hyphens and underscores up to 20', () => {
    for (const ok of ['', '  ', 'IN', 'main_feed-2', 'x'.repeat(20)]) assert.equal(t.checkFeedLabel(ok), '', ok);
    assert.match(t.checkFeedLabel('x'.repeat(21)), /up to 20 characters; this one is 21/);
    for (const bad of ['has space', 'semi;colon', 'ünï']) assert.match(t.checkFeedLabel(bad), /letters, numbers, hyphens and underscores only/);
  });
});

describe('the screens', () => {
  test('the endpoints are the ones the server has, and drafts refresh afterwards', () => {
    const meta = read('../src/store/api/campaignBuilderApi.js'); const google = read('../src/store/api/googleCampaignBuilderApi.js');
    assert.match(meta, /campaign-drafts-catalogs\?adAccountId/); assert.match(meta, /campaign-drafts\/\$\{draftId\}\/catalog/);
    assert.match(meta, /updateDraftCatalog[\s\S]*?invalidatesTags: \['CampaignDraft', 'HomeSummary'\]/);
    assert.match(google, /google-campaign-drafts-merchants\?adAccountId/); assert.match(google, /google-campaign-drafts\/\$\{draftId\}\/retail/);
    assert.match(google, /updateGoogleRetail[\s\S]*?invalidatesTags: \['GoogleCampaignDraft', 'HomeSummary'\]/);
  });
  test('the Meta draft shows the catalog panel and the Google draft the feed panel', () => {
    const panel = read('../src/components/ads/panels/CampaignBuilderPanel.js');
    assert.match(panel, /<CatalogPanel draft=\{draft\} organizationId=\{organizationId\} canChange=\{canChangeLinks\}/); assert.match(panel, /<RetailPanel draft=\{draft\} organizationId=\{organizationId\} canChange=\{canChangeLinks\}/);
  });
  test('editing is only offered on a draft that can still change; the feed panel is for Performance Max only', () => {
    const c = read('../src/components/ads/CatalogSales.js');
    assert.equal((c.match(/draft\.status === 'draft' && canChange/g) || []).length, 2); assert.match(c, /advertisingChannelType !== 'PERFORMANCE_MAX'/); assert.match(c, /canUseCatalog\(draft\)/);
  });
});
