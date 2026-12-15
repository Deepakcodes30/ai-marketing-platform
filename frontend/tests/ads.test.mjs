import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const a = await import('../src/utils/ads.js');
const { NAV_SECTIONS } = await import('../src/constants/navigation.js');
const legacy = await import('../src/constants/legacyRoutes.js');
const SRC = join(import.meta.dirname, '..', 'src');
const read = (p) => readFileSync(join(SRC, p), 'utf8');

describe('platform and create entry', () => {
  test('platform defaults to Meta and only accepts google', () => {
    assert.equal(a.platformFrom(undefined), 'meta'); assert.equal(a.platformFrom('google'), 'google'); assert.equal(a.platformFrom(['google']), 'google'); assert.equal(a.platformFrom('tiktok'), 'meta');
    assert.equal(a.platformLabel('google'), 'Google'); assert.equal(a.platformLabel('x'), 'Meta');
  });
  test('there is one way to create a campaign, and it carries the platform', () => {
    assert.equal(a.createHref('google'), '/ads/campaigns?view=drafts&platform=google'); assert.equal(a.createHref(), '/ads/campaigns?view=drafts&platform=meta'); assert.equal(a.createHref('junk'), '/ads/campaigns?view=drafts&platform=meta');
  });
});

describe('connection', () => {
  test('states', () => {
    assert.equal(a.connection(null).state, 'unknown'); assert.equal(a.connection([]).state, 'none');
    assert.equal(a.connection([{ status: 'connected' }]).state, 'connected'); assert.equal(a.connection([{ status: 'revoked' }]).state, 'reconnect');
    assert.equal(a.connection([{ status: 'connected' }, { status: 'revoked' }]).state, 'partial');
    assert.equal(a.connectionText(a.connection([]), 'Meta'), 'Meta is not connected');
  });
  test('currency comes from either field name', () => { assert.equal(a.accountCurrency([{ currency: 'EUR' }]), 'EUR'); assert.equal(a.accountCurrency([{ currencyCode: 'INR' }]), 'INR'); assert.equal(a.accountCurrency([]), null); });
});

describe('campaign rows', () => {
  const meta = [{ id: 1, name: 'B', status: 'paused', objective: 'SALES' }, { id: 2, name: 'A', status: 'ACTIVE', objective: 'LEADS', insights: [{ spend: 120.5, conversions: 4 }], adAccount: { currency: 'USD' } }];
  test('active first, then by name; both platforms share one shape', () => {
    const rows = a.campaignRows('meta', meta); assert.deepEqual(rows.map((r) => r.id), [2, 1]); assert.equal(rows[0].spend, '$121'); assert.equal(rows[0].conversions, '4'); assert.equal(rows[1].spend, null);
    const g = a.campaignRows('google', [{ id: 5, name: 'S', status: 'ENABLED', advertisingChannelType: 'SEARCH', dailyBudget: 20, adAccount: { currencyCode: 'USD' } }]);
    assert.equal(g[0].detail, 'SEARCH'); assert.equal(g[0].budget, '$20.00'); assert.equal(g[0].active, true);
  });
  test('summary and bad input', () => {
    assert.equal(a.campaignSummary(a.campaignRows('meta', meta)), '2 campaigns, 1 running.'); assert.equal(a.campaignSummary([]), 'No campaigns yet.'); assert.deepEqual(a.campaignRows('meta', null), []);
  });
});

describe('numbers', () => {
  test('unknown stays unknown, never zero', () => {
    assert.equal(a.platformTiles('meta', {}), null); assert.equal(a.platformTiles('meta', { summary: { campaignsWithData: 0 } }), null); assert.equal(a.platformTiles('google', { campaigns: [{ insights: [] }] }), null);
    assert.equal(a.money(null), null); assert.equal(a.money(''), null);
  });
  test('Meta tiles come from the dashboard summary; Google totals from campaign insights', () => {
    const t = a.platformTiles('meta', { summary: { campaignsWithData: 2, spend: 500, revenue: 1500, roas: 3, conversions: 40 }, currency: 'USD' });
    assert.deepEqual(t.map((x) => [x.key, x.value]), [['spend', '$500'], ['revenue', '$1,500'], ['roas', '3.00x'], ['conversions', '40']]);
    const g = a.platformTiles('google', { campaigns: [{ insights: [{ spend: 10, clicks: 100, conversions: 2 }], adAccount: { currencyCode: 'USD' } }, { insights: [{ spend: 15, clicks: 50, conversions: 1 }] }, { insights: [] }] });
    assert.deepEqual(g.map((x) => [x.key, x.value]), [['spend', '$25.00'], ['clicks', '150'], ['conversions', '3']]);
  });
});

describe('needs attention', () => {
  test('only ads items are listed, the rest of Home is ignored', () => {
    const items = a.adsAttention({ pendingApprovalCount: 3, unreadInboxCount: 2, draftCampaignCount: 1, pendingOptimizationCount: 4 }, {});
    assert.deepEqual(items.map((i) => i.key), ['draftCampaignCount', 'pendingOptimizationCount']);
  });
  test('a lost connection comes first', () => {
    const items = a.adsAttention({ activeAnomalyCount: 1 }, { meta: { state: 'reconnect' }, google: { state: 'connected' } });
    assert.deepEqual(items.map((i) => i.href), ['/ads/campaigns?view=manage&platform=meta', '/ads/campaigns?view=manage&platform=meta']); assert.equal(items[0].cta, 'Reconnect');
    assert.deepEqual(a.adsAttention(undefined, undefined), []);
  });
});

describe('creative and insights', () => {
  test('cards per platform, with notes only when there is something', () => {
    assert.deepEqual(a.creativeCards('meta', {}).map((c) => c.href), ['/ads/creative?view=analysis&platform=meta', '/ads/creative?view=dna&platform=meta', '/ads/creative?view=copy&platform=meta']);
    assert.equal(a.creativeCards('meta', { unanalyzedAdCount: 2 })[0].note, '2 ads are ready to analyze'); assert.equal(a.creativeCards('meta', {})[0].note, null);
    assert.deepEqual(a.creativeCards('google', { unanalyzedGoogleAdCount: 1 }).map((c) => [c.href, c.note]), [['/ads/creative?view=analysis&platform=google', '1 ad is ready to analyze']]);
  });
  test('anomalies are split by platform and the worst come first', () => {
    const list = [{ id: 1, platform: 'meta', severity: 'low' }, { id: 2, platform: 'google', severity: 'high' }, { id: 3, severity: 'high' }, { id: 4, platform: 'meta', severity: 'medium' }];
    assert.deepEqual(a.anomaliesFor('meta', list).map((x) => x.id), [1, 3, 4]); assert.deepEqual(a.anomaliesFor('google', list).map((x) => x.id), [2]);
    assert.deepEqual(a.topAnomalies(a.anomaliesFor('meta', list), 2).map((x) => x.id), [3, 4]); assert.deepEqual(a.anomaliesFor('meta', null), []);
  });
});

describe('navigation and untouched pages', () => {
  const ads = NAV_SECTIONS.find((s) => s.key === 'ads');
  test('Ads opens on Overview with Campaigns, Creative and Insights beside it', () => {
    assert.equal(ads.href, '/ads'); assert.deepEqual(ads.items.filter((i) => !i.more).map((i) => i.label), ['Overview', 'Campaigns', 'Creative', 'Insights']);
  });
  test('every old Ads page still opens, now inside Campaigns, Creative, Insights or Create campaign', () => {
    const { LEGACY_ROUTES } = legacy; const listed = ads.items.flatMap((i) => [i.href, ...(i.also || [])]);
    for (const h of ['/meta-ads', '/google-ads', '/campaign-planner', '/campaign-builder', '/optimization', '/ad-copy', '/creative-intelligence', '/creative-dna', '/google-creative-intelligence', '/google-intelligence']) {
      const r = LEGACY_ROUTES.find((x) => x.redirect && x.from === h); assert.ok(r, h); assert.ok(listed.includes(r.to.split(/[?#]/)[0]), `${h} opens ${r.to}, which is in Ads`); assert.ok(!listed.includes(h), `${h} is not a place of its own`);
    }
    assert.equal(ads.items.filter((i) => i.more).length, 0, 'no More dropdown on Ads: Create campaign is the button on the page');
  });
  test('Experiments live under Analytics, not Ads (final target navigation)', () => { assert.ok(!ads.items.some((i) => /experiments/.test(i.href))); assert.ok(NAV_SECTIONS.find((s) => s.key === 'analytics').items.some((i) => i.href === '/analytics/experiments' && !i.more)); });
  test('the hubs only read: no mutations are imported', () => {
    // Creative has one deliberate action (update what is working); its own tests check that nothing is approved from there.
    for (const f of ['pages/ads/index.js', 'pages/ads/campaigns.js', 'pages/ads/insights.js', 'components/ads/AdsPage.js']) { const s = read(f); assert.ok(!/use\w+Mutation/.test(s), `${f} has no mutation`); assert.ok(!/Mutation\b/.test(s), f); }
  });
  test('the single Create campaign button goes to the guided flow; the frame guards the page', () => {
    const s = read('components/ads/AdsPage.js'); assert.match(s, /createHref\(platform\)/); assert.match(s, /useAuthGuard/); assert.match(s, /useWorkspaceGuard/);
  });
  test('platform is kept in the address, not in state', () => { const s = read('components/ads/PlatformSwitch.js'); assert.match(s, /router\.replace/); assert.match(s, /shallow: true/); assert.ok(!/useState/.test(s)); });
  test('the existing ad pages were not changed to know about the hub', () => { for (const f of ['pages/meta-ads/index.js', 'pages/google-ads/index.js', 'pages/campaign-planner/index.js']) assert.ok(!/utils\/ads['"]/.test(read(f)), f); });
});

describe('ad account pickers', () => {
  const g = (id) => id.googleCustomerId;
  test('an account with no name shows its number, and choosing it works and shows as chosen', () => {
    const list = [{ id: 1, name: null, googleCustomerId: '1234567890' }, { id: 2, name: 'Berce', googleCustomerId: '999' }];
    const none = a.accountPicker(list, g, '');
    assert.deepEqual(none.options, ['1234567890', 'Berce']); assert.equal(none.value, '');
    assert.equal(none.idFor('1234567890'), '1');
    const picked = a.accountPicker(list, g, '1');
    assert.equal(picked.value, '1234567890'); // the value is one of the options, so the dropdown keeps the choice
    assert.ok(picked.options.includes(picked.value));
  });
  test('two accounts with the same name are told apart by number, and each maps to its own id', () => {
    const list = [{ id: 1, name: 'Shop', googleCustomerId: '111' }, { id: 2, name: 'Shop', googleCustomerId: '222' }, { id: 3, name: 'Other', googleCustomerId: '333' }];
    const p = a.accountPicker(list, g, '2');
    assert.deepEqual(p.options, ['Shop (111)', 'Shop (222)', 'Other']);
    assert.equal(p.value, 'Shop (222)'); assert.equal(p.idFor('Shop (222)'), '2'); assert.equal(p.idFor('Shop (111)'), '1');
  });
  test('no accounts, an unknown choice and a bad list are all harmless', () => {
    assert.deepEqual(a.accountPicker([], g, '3').options, []); assert.equal(a.accountPicker(undefined, g, '3').value, ''); assert.equal(a.accountPicker([{ id: 1, name: 'A' }], g, '9').idFor('nope'), '');
  });
  test('every ad account dropdown uses the picker (none compares names by hand any more)', () => {
    for (const f of ['components/ads/panels/CampaignBuilderPanel.js', 'components/ads/panels/CampaignPlannerPanel.js']) assert.ok(!/a\.name \|\| a\.(metaAdAccountId|googleCustomerId)\)/.test(read(f)), f);
  });
});

describe('money with an unknown currency', () => {
  test('an account whose currency is not known shows the plain number, never a guessed dollar sign', () => {
    assert.equal(a.money(1000, null), '1,000'); assert.equal(a.money(1000, ''), '1,000'); assert.equal(a.money(1000, undefined), '1,000');
    assert.ok(a.money(1000, 'INR').includes('1,000') && a.money(1000, 'INR') !== '1,000'); assert.ok(!a.money(1000, 'INR').includes('$'));
  });
  test('no screen falls back to USD any more', () => {
    for (const f of ['utils/ads.js', 'components/ads/panels/MetaAdsPanel.js', 'components/ads/panels/GoogleSearchIntelligencePanel.js']) assert.ok(!/\|\| 'USD'/.test(read(f)), f);
  });
});
