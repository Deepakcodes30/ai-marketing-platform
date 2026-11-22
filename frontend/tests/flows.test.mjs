import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const SRC = join(import.meta.dirname, '..', 'src');
const read = (p) => readFileSync(join(SRC, p), 'utf8');
const content = await import('../src/utils/content.js');
const tagsOf = (file) => [...read(file).matchAll(/invalidatesTags: ([^\n]*)/g)].map((m) => m[1]);

// Final user-flow testing (Step 28). The browser walk-through (tests/e2e/flows_e2e.py) found these three things; the unit tests keep them from coming back.
describe('Home and Brand Setup refresh after the changes that affect them', () => {
  const MUST = {
    'store/api/brandProfileApi.js': ['HomeSummary', 'BrandSetup', 'BusinessBrainVersions'],
    'store/api/socialPostApi.js': ['HomeSummary'],
    'store/api/inboxApi.js': ['HomeSummary'],
    'store/api/socialAccountApi.js': ['HomeSummary', 'BrandSetup'],
    'store/api/campaignBuilderApi.js': ['HomeSummary'],
    'store/api/googleCampaignBuilderApi.js': ['HomeSummary'],
    'store/api/personaApi.js': ['BrandSetup', 'BusinessBrainVersions'], 'store/api/productApi.js': ['BrandSetup', 'BusinessBrainVersions'],
    'store/api/competitorApi.js': ['BrandSetup', 'BusinessBrainVersions'], 'store/api/brandVoiceApi.js': ['BrandSetup', 'BusinessBrainVersions'], 'store/api/customerLanguageApi.js': ['BrandSetup', 'BusinessBrainVersions'],
  };
  for (const [file, tags] of Object.entries(MUST)) {
    test(`${file} invalidates ${tags.join(', ')}`, () => {
      const lines = tagsOf(file); assert.ok(lines.length > 0);
      const main = lines.filter((l) => !/^\[\{ type: '(Product)', id: productId \}\]$/.test(l.trim()));
      for (const t of tags) assert.ok(main.some((l) => l.includes(`'${t}'`)), `${t} is invalidated somewhere in ${file}`);
    });
  }
  test('every post, inbox and draft mutation refreshes Home (no mutation is left out)', () => {
    for (const f of ['store/api/socialPostApi.js', 'store/api/inboxApi.js', 'store/api/campaignBuilderApi.js']) assert.ok(tagsOf(f).every((l) => l.includes("'HomeSummary'")), f);
  });
  test('approving a Meta campaign draft also refreshes the campaign list', () => {
    const s = read('store/api/campaignBuilderApi.js'); const i = s.indexOf('approveCampaignDraft');
    assert.match(s.slice(i, i + 400), /invalidatesTags: \[[^\]]*'MetaCampaign'/);
  });
  test('the tags exist', () => { const s = read('store/api/baseApi.js'); for (const t of ['HomeSummary', 'BrandSetup', 'BusinessBrainVersions', 'MetaCampaign', 'GoogleCampaign']) assert.match(s, new RegExp(`'${t}'`)); });
});

describe('a scheduled post that is not approved says so and can be approved where it is listed', () => {
  const P = (status, approvalStatus = 'pending') => ({ id: 1, status, approvalStatus });
  test('blockedByApproval', () => {
    assert.equal(content.blockedByApproval(P('scheduled')), true); assert.equal(content.blockedByApproval(P('scheduled', 'approved')), false); assert.equal(content.blockedByApproval(P('scheduled', 'rejected')), false);
    for (const s of ['draft', 'published', 'failed']) assert.equal(content.blockedByApproval(P(s)), false);
  });
  test('the row shows the badge, the explanation and the Approve button for it', () => {
    const l = read('components/content/PostList.js');
    assert.match(l, /needsApproval = isAwaitingApproval\(post\) \|\| blocked/); assert.match(l, /\{needsApproval && <span[^>]*>awaiting approval/); assert.match(l, /\{needsApproval && \(\s*<>/); assert.match(l, /data-blocked/);
  });
});

describe('saving the brand profile returns the person to where they came from', () => {
  const s = read('components/settings/panels/BrandProfilePanel.js');
  test('first-time setup goes on to Home; editing an existing profile goes back to Settings', () => {
    assert.match(s, /const wasSet = hasMeaningfulProfile\(profileData\?\.brandProfile\)/); assert.match(s, /router\.push\(wasSet \? '\/settings' : '\/dashboard'\)/);
  });
  test('wasSet is read before the save (the save refreshes the profile)', () => { assert.ok(s.indexOf('const wasSet') < s.indexOf('await updateBrandProfile(')); });
});

describe('the flow test covers all six workflows', () => {
  const t = readFileSync(join(import.meta.dirname, 'e2e', 'flows_e2e.py'), 'utf8');
  test('one section per workflow in the plan', () => {
    for (const h of ['1. New user', '2. Content', '3. Ads', '4. Analytics', '5. Inbox', '6. Settings']) assert.ok(t.includes(`print('${h}`), h);
  });
  test('it is stateful and does not mock the thing it is testing', () => { assert.match(t, /class Sim/); assert.match(t, /sim\.posts\[0\]\['status'\] == 'published'/); assert.match(t, /sim\.brand\['name'\] == 'New Name Co'/); });
});
