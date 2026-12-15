import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const a = await import('../src/utils/adAssets.js');
const ads = await import('../src/utils/ads.js');
const SRC = join(import.meta.dirname, '..', 'src');
const read = (p) => readFileSync(join(SRC, p), 'utf8');

describe('there is no approval step for ad creatives', () => {
  test('the approval controls, API slice and badges are gone', () => {
    assert.equal(existsSync(join(SRC, 'components/content/AdUseControl.js')), false);
    assert.equal(existsSync(join(SRC, 'store/api/adAssetApi.js')), false);
    for (const f of ['components/content/library/ImagesPanel.js', 'components/content/library/VideosPanel.js', 'components/content/library/CarouselsPanel.js', 'components/ads/panels/CampaignBuilderPanel.js']) {
      const s = read(f);
      assert.doesNotMatch(s, /AdUseControl|adAssetApi|Not approved|Held back|Needs your approval/i, f);
    }
  });
  test('the picker shows pictures only, with no standing badge', () => {
    const s = read('components/ads/panels/CampaignBuilderPanel.js');
    assert.doesNotMatch(s, /data-standing|selectionWarning|opt\.standing/);
  });
});

describe('why a creative is in the campaign', () => {
  test('who chose it, with the recorded reasons', () => {
    assert.equal(a.selectionNote(null), null);
    assert.equal(a.selectionNote({ source: 'person' }).who, 'You chose this');
    assert.equal(a.selectionNote({ source: 'automatic' }).who, 'Chosen automatically');
    const ai = a.selectionNote({ source: 'ai', aiReason: 'It matches the goal.', reasons: ['made for this product'] });
    assert.equal(ai.who, 'Chosen by the AI'); assert.deepEqual(ai.lines, ['It matches the goal.', 'made for this product']);
  });
  test('a chosen existing post says so, and no longer talks about review or approval', () => {
    const n = a.selectionNote({ source: 'person', existingPost: 'instagram', qualityStatus: 'needs_review' });
    assert.equal(n.who, 'You chose this post'); assert.match(n.lines[0], /Instagram post, used as it is/);
    assert.doesNotMatch(JSON.stringify(a.selectionNote({ source: 'person', qualityStatus: 'needs_review' })), /review|approv/i);
  });
});

describe('one Create campaign flow', () => {
  test('Create campaign goes straight to the Drafts view of the platform', () => {
    assert.equal(ads.createHref('google'), '/ads/campaigns?view=drafts&platform=google');
    assert.equal(ads.createHref(), '/ads/campaigns?view=drafts&platform=meta');
  });
  test('the old address forwards to Drafts and keeps what the link carried', async () => {
    const legacy = await import('../src/utils/legacyRoutes.js');
    assert.equal(legacy.redirectTarget('/ads/create', {}), '/ads/campaigns?view=drafts');
    assert.equal(legacy.redirectTarget('/ads/create', { platform: 'google', goal: 'Sell more', plan: '4' }), '/ads/campaigns?view=drafts&platform=google&goal=Sell+more&plan=4');
    const page = read('pages/ads/create.js');
    assert.match(page, /LegacyRedirect from="\/ads\/create"/);
    assert.ok(page.split('\n').length < 12, 'the page only forwards; it is not a second form');
  });
  test('"Build a draft from this plan" opens Drafts with the plan filled in, the same way for both platforms', () => {
    assert.equal(ads.planBuildHref('meta', { id: 7, adAccountId: 3, budgetAmount: '500.00', goalDescription: ' Sell diyas ' }), '/ads/campaigns?view=drafts&platform=meta&plan=7&account=3&budget=500.00&goal=Sell+diyas');
    assert.equal(ads.planBuildHref('google', { id: 9 }), '/ads/campaigns?view=drafts&platform=google&plan=9');
    const s = read('components/ads/panels/CampaignPlannerPanel.js');
    assert.equal((s.match(/data-build-from-plan/g) || []).length, 2);
  });
});

describe('the Drafts form leaves the structure to the AI', () => {
  const s = read('components/ads/panels/CampaignBuilderPanel.js');
  test('there is no "ad variants per ad set" choice and nothing is sent for it', () => {
    assert.doesNotMatch(s, /adsPerAdSet|Ad variants per ad set/);
  });
  test('the Meta form reads what the link carries (goal, plan, account, budget)', () => {
    const meta = s.slice(s.indexOf('function MetaCampaignBuilderSection'), s.indexOf('function BiddingPanel'));
    assert.match(meta, /prefillFromQuery\(router\.query\)/);
  });
  test('the new-creatives choice says what it does, and each draft ad can make a new picture or use an existing post', () => {
    assert.match(s, /Also generate fresh creatives for this campaign/);
    assert.match(s, /3 new ad images are made now for this campaign/);
    assert.match(s, /data-regenerate-creative/); assert.match(s, /Make a new picture/);
    assert.match(s, /data-use-existing-post/); assert.match(s, /Facebook posts/); assert.match(s, /Instagram posts/);
  });
  test('a chosen post is shown as the ad, and posts are only offered on automatic placements', () => {
    assert.match(s, /data-existing-post-text/);
    assert.match(s, /postsAllowed/);
  });
});

describe('Google drafts look like Meta drafts', () => {
  const s = read('components/ads/panels/CampaignBuilderPanel.js');
  const google = s.slice(s.indexOf('function GoogleDraftCard'), s.indexOf('function GoogleCampaignBuilderSection'));
  test('same title size, status words and colours', () => {
    assert.match(google, /<p className="text-sm font-medium text-ink-900">\{draft\.name\}<\/p>/);
    assert.match(google, /GOOGLE_STATUS_LABELS\[draft\.status\]/);
    assert.match(s, /approved: 'Created on Google \(paused\)'/);
  });
  test('same approve step: buttons, a confirmation before real objects exist, and a try-again block after a failure', () => {
    assert.match(google, /Approve &amp; create on Google/);
    assert.match(google, /Confirm before creating real objects on Google/);
    assert.match(google, /Yes, create these real objects/);
    assert.match(google, /Try again/);
    assert.match(google, /Real Google campaign ID/);
  });
});
