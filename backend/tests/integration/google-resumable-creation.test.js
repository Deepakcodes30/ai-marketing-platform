const h = require('../helpers/db');
const fakeGoogle = require('../helpers/fakeGoogle');
const { test, describe, afterEach, after } = require('node:test');
const assert = require('node:assert/strict');
const { encrypt } = require('../../src/utils/tokenEncryption.util');
const b = require('../../src/services/googleCampaignBuilder.service');

let g;
afterEach(() => { if (g) g.restore(); g = null; });
after(() => h.sequelize.close());

const setup = async ({ groups = 2, keywords = 3, ads = 2, draftVals = {}, assets = null, audienceKeywords = null } = {}) => {
  const ws = await h.makeWorkspace();
  await h.sequelize.query("UPDATE organizations SET country = 'India' WHERE id = ?", { replacements: [ws.org] });
  const acct = await h.row('google_ad_accounts', { organization_id: ws.org, connected_by_user_id: ws.owner.id, status: 'connected', google_customer_id: '1234567890', refresh_token: encrypt('refresh'), currency_code: 'INR' });
  const draft = await h.row('google_campaign_drafts', {
    organization_id: ws.org, ad_account_id: acct, created_by_user_id: ws.owner.id, name: `Search ${h.unique()}`, advertising_channel_type: 'SEARCH', daily_budget: 500, currency: 'INR',
    status: 'draft', end_date: new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10), contains_eu_political_advertising: false, ...(assets ? { assets: JSON.stringify(assets) } : {}), ...draftVals,
  });
  for (let a = 1; a <= groups; a += 1) {
    const group = await h.row('google_campaign_draft_ad_groups', {
      campaign_draft_id: draft, name: `Group ${a} ${h.unique()}`, ...(audienceKeywords ? { audience_keywords: JSON.stringify(audienceKeywords) } : {}),
      keywords: JSON.stringify(Array.from({ length: keywords }, (_, k) => ({ text: `kw ${a} ${k}`, matchType: k % 2 ? 'EXACT' : 'PHRASE' }))),
    });
    for (let d = 1; d <= ads; d += 1) {
      await h.row('google_campaign_draft_ads', {
        campaign_draft_ad_group_id: group, final_url: 'https://shop.test/page', headlines: JSON.stringify([`Headline ${a}-${d} one`, `Headline ${a}-${d} two`, `Headline ${a}-${d} three`]),
        descriptions: JSON.stringify(['Description one here', 'Description two here']),
      });
    }
  }
  g = fakeGoogle.create();
  return { ws, draft, acct };
};
const approve = (c) => b.approveDraft(c.ws.org, c.ws.owner.id, c.draft);
const reload = (c) => h.models.GoogleCampaignDraft.findByPk(c.draft, { include: [{ model: h.models.GoogleCampaignDraftAdGroup, as: 'adGroups', include: [{ model: h.models.GoogleCampaignDraftAd, as: 'ads' }] }] });
const totals = () => ({
  budgets: g.account.count('campaignBudgets'), campaigns: g.account.count('campaigns'), adGroups: g.account.count('adGroups'), keywords: g.account.count('adGroupCriteria'), ads: g.account.count('adGroupAds'),
});
const FULL = { budgets: 1, campaigns: 1, adGroups: 2, keywords: 6, ads: 4 };

describe('Google Search creation is resumable', () => {
  test('an account whose time zone was never saved: it is read from Google, saved, and the campaign starts in the future there (not "in the past")', async () => {
    const c = await setup(); await approve(c);
    assert.deepEqual(totals(), FULL);
    const started = g.account.objects.find((o) => o.path === 'campaigns').body.startDateTime;
    assert.ok(started > new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Calcutta' }), `start ${started} is after now in the customer's zone`);
    const [row] = await h.sequelize.query('SELECT time_zone, name, currency_code FROM google_ad_accounts WHERE id = ?', { replacements: [c.acct], type: h.sequelize.QueryTypes.SELECT });
    assert.equal(row.time_zone, 'Asia/Calcutta'); assert.equal(row.name, 'Berce'); assert.equal(row.currency_code, 'INR');
  });
  test('a saved time zone is used as it is, without asking Google', async () => {
    const c = await setup(); await h.sequelize.query("UPDATE google_ad_accounts SET time_zone = 'Asia/Calcutta' WHERE id = ?", { replacements: [c.acct] });
    await approve(c);
    assert.equal(g.state.queries.filter((q) => /SELECT customer\.time_zone/.test(JSON.stringify(q))).length, 0);
    assert.deepEqual(totals(), FULL);
  });
  test('if the time zone can be neither found nor read, nothing is created and the person is told to try again', async () => {
    const c = await setup(); g.state.timeZoneFails = true;
    await assert.rejects(() => approve(c), (e) => e.statusCode === 502 && /time zone/.test(e.message) && /Nothing was created/.test(e.message));
    assert.deepEqual(totals(), { budgets: 0, campaigns: 0, adGroups: 0, keywords: 0, ads: 0 });
    g.state.timeZoneFails = false; await approve(c); assert.deepEqual(totals(), FULL);
  });
  test('a clean approval creates each object once and saves every real id', async () => {
    const c = await setup(); await approve(c);
    assert.deepEqual(totals(), FULL);
    const d = await reload(c);
    assert.equal(d.status, 'approved'); assert.ok(d.googleBudgetId && d.googleCampaignId);
    for (const ag of d.adGroups) { assert.ok(ag.googleAdGroupId); assert.equal(ag.googleKeywordIds.length, 3); for (const ad of ag.ads) assert.ok(ad.googleAdId); }
  });

  for (const [path, at, label] of [['campaignBudgets', 1, 'budget'], ['campaigns', 1, 'campaign'], ['adGroups', 1, 'first ad group'], ['adGroups', 2, 'second ad group'], ['adGroupCriteria', 1, 'first keywords'], ['adGroupAds', 1, 'first ad'], ['adGroupAds', 3, 'third ad']]) {
    test(`the ${label} is created, the answer is lost, and a retry adopts it - nothing is duplicated`, async () => {
      const c = await setup();
      g.account.failAt(path, at, 'lost-response');
      await assert.rejects(() => approve(c), (e) => e.statusCode === 502 && /approve again to continue/.test(e.message));
      assert.equal((await reload(c)).status, 'draft', 'a resumable failure leaves the draft approvable, not failed');
      g.account.clearFaults();
      await approve(c);
      assert.deepEqual(totals(), FULL);
      assert.equal((await reload(c)).status, 'approved');
      assert.equal((await reload(c)).errorMessage, null);
    });
  }

  test('a write that never reached Google is simply created on retry', async () => {
    const c = await setup();
    g.account.failAt('adGroups', 2, 'never-landed');
    await assert.rejects(() => approve(c));
    const mid = await reload(c);
    assert.ok(mid.googleCampaignId); assert.equal(totals().adGroups, 1);
    g.account.clearFaults(); await approve(c);
    assert.deepEqual(totals(), FULL);
  });

  test('Google refusing a step leaves the draft retryable, and what exists is kept and counted', async () => {
    const c = await setup();
    g.account.failAt('adGroupAds', 3, 'rejected');
    await assert.rejects(() => approve(c), (e) => /Google rejected adGroupAds/.test(e.message));
    const d = await reload(c);
    assert.equal(d.status, 'draft'); assert.match(d.errorMessage, /rejected/);
    assert.equal(totals().ads, 2);
    g.account.clearFaults(); await approve(c);
    assert.deepEqual(totals(), FULL);
  });

  test('a retry creates ONLY what is missing', async () => {
    const c = await setup();
    g.account.failAt('adGroupAds', 3, 'rejected');
    await assert.rejects(() => approve(c)); g.account.clearFaults();
    const before = { budgets: g.account.creates('campaignBudgets'), campaigns: g.account.creates('campaigns'), groups: g.account.creates('adGroups'), kw: g.account.creates('adGroupCriteria'), ads: g.account.creates('adGroupAds') };
    await approve(c);
    assert.equal(g.account.creates('campaignBudgets'), before.budgets);
    assert.equal(g.account.creates('campaigns'), before.campaigns);
    assert.equal(g.account.creates('adGroups'), before.groups);
    assert.equal(g.account.creates('adGroupCriteria'), before.kw);
    assert.equal(g.account.creates('adGroupAds') - before.ads, 2, 'only the two ads that were missing');
  });

  test('a crash at ANY point still ends with exactly one of everything (every write, lost then retried)', async () => {
    const steps = [['campaignBudgets', 1], ['campaigns', 1], ['campaignCriteria', 1], ['adGroups', 1], ['adGroupCriteria', 1], ['adGroupAds', 1], ['adGroups', 2], ['adGroupCriteria', 2], ['adGroupAds', 2], ['adGroupAds', 4]];
    for (const [path, at] of steps) {
      const c = await setup();
      g.account.failAt(path, at, 'lost-response');
      await assert.rejects(() => approve(c), undefined, `${path}#${at}`);
      g.account.clearFaults(); await approve(c);
      assert.deepEqual(totals(), FULL, `${path}#${at}`);
      g.restore(); g = null;
    }
  });

  test('a campaign of the same name that is NOT this draft\'s is never adopted', async () => {
    const c = await setup();
    const name = (await reload(c)).name;
    g.account.mutate('campaigns', { operations: [{ create: { name, status: 'PAUSED', campaignBudget: 'customers/1234567890/campaignBudgets/someone-elses' } }] });
    await assert.rejects(() => approve(c), (e) => /DUPLICATE_CAMPAIGN_NAME/.test(e.message));
    assert.equal((await reload(c)).googleCampaignId, null);
  });

  test('a draft left "failed" by an older version can be resumed, and it adopts what exists', async () => {
    const c = await setup();
    g.account.failAt('adGroupAds', 2, 'lost-response');
    await assert.rejects(() => approve(c)); g.account.clearFaults();
    await h.sequelize.query("UPDATE google_campaign_drafts SET status = 'failed' WHERE id = ?", { replacements: [c.draft] });
    await approve(c);
    assert.deepEqual(totals(), FULL);
  });

  test('an already approved draft is not processed again', async () => {
    const c = await setup(); await approve(c);
    const before = g.account.mutations.length;
    await approve(c).catch(() => {}); // refused, or the saved result is replayed - either way nothing more is sent to Google
    assert.equal(g.account.mutations.length, before);
    assert.deepEqual(totals(), FULL);
  });
});

describe('Performance Max adoption', () => {
  test('an interrupted attempt of THIS draft is found; another campaign with the same name is not', async () => {
    const c = await setup({ draftVals: { advertising_channel_type: 'PERFORMANCE_MAX' } });
    const draft = await h.models.GoogleCampaignDraft.findByPk(c.draft);
    const headers = { Authorization: 'Bearer x' };
    const pmax = require('../../src/services/googlePerformanceMax.service');
    assert.equal(await b.findExistingPerformanceMax({ headers, customerId: '1234567890', draft }), null);
    // someone else's campaign with the same name, on its own budget
    const theirBudget = g.account.mutate('campaignBudgets', { operations: [{ create: { name: 'Their budget' } }] }).results[0].resourceName;
    g.account.mutate('campaigns', { operations: [{ create: { name: draft.name, status: 'PAUSED', advertisingChannelType: 'PERFORMANCE_MAX', campaignBudget: theirBudget } }] });
    assert.equal(await b.findExistingPerformanceMax({ headers, customerId: '1234567890', draft }), null);
    // Google refuses a duplicate name, so take the other campaign away before this draft's own request runs
    g.account.objects.find((o) => o.path === 'campaigns' && o.body.campaignBudget === theirBudget).removed = true;
    // this draft's own, created by a request whose answer was lost
    g.account.failAt('googleAds', 1, 'lost-response');
    const own = { mutateOperations: [{ campaignBudgetOperation: { create: { name: pmax.pmaxBudgetName(draft) } } }, { campaignOperation: { create: { name: draft.name, status: 'PAUSED', advertisingChannelType: 'PERFORMANCE_MAX' } } }] };
    assert.throws(() => g.account.mutateAll(own), /socket hang up/);
    g.account.clearFaults();
    const found = await b.findExistingPerformanceMax({ headers, customerId: '1234567890', draft });
    assert.ok(found.campaign && found.budget && found.assetGroup, 'the interrupted campaign, its budget and asset group are found');
    assert.notEqual(found.budget, theirBudget);
  });
});

describe('an edit or removal made on Google between attempts is respected', () => {
  const adsIn = () => g.account.objects.filter((o) => o.path === 'adGroupAds');
  const crashAfterFirstAds = async (c) => { g.account.failAt('adGroupAds', 3, 'rejected'); await assert.rejects(() => approve(c)); g.account.clearFaults(); };

  test('an ad whose headlines were edited on Google is still recognised, and left as the person changed it', async () => {
    const c = await setup(); await crashAfterFirstAds(c);
    const first = adsIn()[0];
    first.body.ad.responsiveSearchAd.headlines = [{ text: 'Totally rewritten headline' }, { text: 'Another new one' }, { text: 'And a third' }];
    first.body.ad.finalUrls = ['https://shop.test/new-landing-page'];
    await approve(c);
    assert.equal(adsIn().length, 4, 'no extra ad was created for the edited one');
    assert.equal(first.body.ad.responsiveSearchAd.headlines[0].text, 'Totally rewritten headline');
    const d = await reload(c);
    assert.ok(d.adGroups.flatMap((ag) => ag.ads).every((ad) => ad.googleAdId));
    assert.ok(d.adGroups.flatMap((ag) => ag.ads).some((ad) => ad.googleAdId === first.resourceName));
  });
  test('an ad the person removed on Google is not created again', async () => {
    const c = await setup(); await crashAfterFirstAds(c);
    const first = adsIn()[0]; g.account.remove(first.resourceName);
    await approve(c);
    assert.equal(adsIn().filter((o) => !o.removed).length, 3);
    assert.equal(adsIn().length, 4);
  });
  test('every ad carries the marker that names the draft ad it came from', async () => {
    const c = await setup(); await approve(c);
    const markers = adsIn().map((o) => o.body.ad.urlCustomParameters[0]);
    assert.ok(markers.every((m) => m.key === 'mkt_ad'));
    assert.equal(new Set(markers.map((m) => m.value)).size, 4);
  });
  test('an ad from before markers existed is still recognised by its landing page and headlines', async () => {
    const c = await setup({ groups: 1, ads: 1 });
    const draft = await reload(c);
    const ag = draft.adGroups[0]; const ad = ag.ads[0];
    const budget = g.account.mutate('campaignBudgets', { operations: [{ create: { name: `${draft.name} Budget #${draft.id}`.slice(0, 120) } }] }).results[0].resourceName;
    const camp = g.account.mutate('campaigns', { operations: [{ create: { name: draft.name, status: 'PAUSED', campaignBudget: budget } }] }).results[0].resourceName;
    const grp = g.account.mutate('adGroups', { operations: [{ create: { name: ag.name, campaign: camp } }] }).results[0].resourceName;
    g.account.mutate('adGroupAds', { operations: [{ create: { adGroup: grp, status: 'PAUSED', ad: { finalUrls: [ad.finalUrl], responsiveSearchAd: { headlines: ad.headlines.map((text) => ({ text })), descriptions: [] } } } }] });
    await approve(c);
    assert.equal(adsIn().length, 1);
  });
});

describe('assets and audience signals are reconciled one by one', () => {
  const ASSETS = { callouts: ['Free delivery', 'Easy returns', '24/7 support'], structuredSnippet: { header: 'Types', values: ['Sofas', 'Beds', 'Tables'] } };
  const linked = () => g.account.objects.filter((o) => o.path === 'campaignAssets' && !o.removed).map((o) => { const a = g.account.find(o.body.asset).body; return a.calloutAsset?.calloutText || `snippet:${a.structuredSnippetAsset.header}`; });

  test('a clean approval links every callout and the snippet', async () => {
    const c = await setup({ assets: ASSETS }); await approve(c);
    assert.deepEqual(linked().sort(), ['Easy returns', 'Free delivery', 'snippet:Types', '24/7 support'].sort());
  });
  test('if the campaign already has some of them, only the missing ones are added', async () => {
    const c = await setup({ assets: ASSETS });
    g.account.failAt('adGroups', 1, 'rejected');
    await assert.rejects(() => approve(c)); g.account.clearFaults();
    // the person removed one callout and added their own callout on Google
    const ours = g.account.objects.filter((o) => o.path === 'campaignAssets');
    const easy = ours.find((o) => g.account.find(o.body.asset).body.calloutAsset?.calloutText === 'Easy returns'); g.account.remove(easy.resourceName);
    const mine = g.account.mutate('assets', { operations: [{ create: { calloutAsset: { calloutText: 'My own callout' } } }] }).results[0].resourceName;
    g.account.mutate('campaignAssets', { operations: [{ create: { campaign: (await reload(c)).googleCampaignId, asset: mine, fieldType: 'CALLOUT' } }] });
    const before = g.account.objects.filter((o) => o.path === 'assets').length;
    await approve(c);
    assert.equal(g.account.objects.filter((o) => o.path === 'assets').length, before, 'nothing was missing, so nothing was created');
    assert.ok(!linked().includes('Easy returns'), 'a callout the person removed stays removed');
    assert.ok(linked().includes('My own callout'));
  });
  test('a callout deleted on Google is not added back', async () => {
    const c = await setup({ assets: ASSETS });
    g.account.failAt('adGroups', 1, 'rejected');
    await assert.rejects(() => approve(c)); g.account.clearFaults();
    const target = g.account.objects.find((o) => o.path === 'campaignAssets' && g.account.find(o.body.asset).body.calloutAsset?.calloutText === 'Free delivery');
    g.account.objects.splice(g.account.objects.indexOf(target), 1); // really gone
    await approve(c);
    assert.ok(!linked().includes('Free delivery'));
    assert.equal(linked().length, 3);
  });
  test('a callout whose text was edited on Google (a new asset replaces the old link) is not added again', async () => {
    const c = await setup({ assets: ASSETS });
    g.account.failAt('adGroups', 1, 'rejected');
    await assert.rejects(() => approve(c)); g.account.clearFaults();
    const old = g.account.objects.find((o) => o.path === 'campaignAssets' && g.account.find(o.body.asset).body.calloutAsset?.calloutText === 'Free delivery');
    g.account.remove(old.resourceName);
    const edited = g.account.mutate('assets', { operations: [{ create: { calloutAsset: { calloutText: 'Free delivery over 500' } } }] }).results[0].resourceName;
    g.account.mutate('campaignAssets', { operations: [{ create: { campaign: (await reload(c)).googleCampaignId, asset: edited, fieldType: 'CALLOUT' } }] });
    const created = g.account.objects.filter((o) => o.path === 'assets').length;
    await approve(c);
    assert.equal(g.account.objects.filter((o) => o.path === 'assets').length, created, 'no asset was created for the edited callout');
    assert.deepEqual(linked().filter((t) => /delivery/i.test(t)), ['Free delivery over 500']);
  });
  test('a crash between creating a callout asset and linking it still ends with it linked exactly once', async () => {
    const c = await setup({ assets: ASSETS });
    // (assets are a soft step, so the process is made to stop right after it, as a crash would)
    g.account.failAt('campaignAssets', 1, 'lost-response');
    g.account.failAt('adGroups', 1, 'rejected');
    await assert.rejects(() => approve(c));
    g.account.clearFaults();
    await approve(c);
    assert.deepEqual(linked().sort(), ['Easy returns', 'Free delivery', 'snippet:Types', '24/7 support'].sort());
  });
});

describe('audience signals are reconciled one by one', () => {
  const interests = (group) => g.account.objects.filter((o) => o.path === 'adGroupCriteria' && o.body.userInterest && o.body.adGroup === group).map((o) => ({ category: o.body.userInterest.userInterestCategory.split('/').pop(), removed: Boolean(o.removed), o }));
  test('only the missing interests are added; a removed one stays removed; the person\'s own are kept', async () => {
    const c = await setup({ groups: 1, ads: 1, audienceKeywords: ['homeowners', 'furniture', 'interiors'] });
    g.account.failAt('adGroupAds', 1, 'rejected');
    await assert.rejects(() => approve(c)); g.account.clearFaults();
    const group = (await reload(c)).adGroups[0].googleAdGroupId;
    assert.deepEqual(interests(group).map((i) => i.category).sort(), ['furniture', 'homeowners', 'interiors']);
    g.account.remove(interests(group).find((i) => i.category === 'furniture').o.resourceName);
    g.account.mutate('adGroupCriteria', { operations: [{ create: { adGroup: group, status: 'ENABLED', userInterest: { userInterestCategory: 'customers/1234567890/userInterests/theirown' } } }] });
    const before = g.account.creates('adGroupCriteria');
    await approve(c);
    assert.equal(g.account.creates('adGroupCriteria'), before, 'all three wanted interests were already present or deliberately removed');
    assert.equal(interests(group).filter((i) => !i.removed).length, 3);
  });
  test('a crash that left one of three interests means only the other two are added', async () => {
    const c = await setup({ groups: 1, ads: 1, audienceKeywords: ['homeowners', 'furniture', 'interiors'] });
    g.account.failAt('adGroupAds', 1, 'rejected');
    await assert.rejects(() => approve(c)); g.account.clearFaults();
    const group = (await reload(c)).adGroups[0].googleAdGroupId;
    for (const i of interests(group).slice(1)) g.account.objects.splice(g.account.objects.indexOf(i.o), 1);
    assert.equal(interests(group).length, 1);
    await approve(c);
    assert.deepEqual(interests(group).map((i) => i.category).sort(), ['furniture', 'homeowners', 'interiors']);
  });
});

describe('what a person deleted on Google is never brought back', () => {
  const objs = (path) => g.account.objects.filter((o) => o.path === path);
  const stopAfterGroups = async (c) => { g.account.failAt('adGroupAds', 1, 'rejected'); await assert.rejects(() => approve(c)); g.account.clearFaults(); };

  test('a keyword removed on Google stays removed; the missing ones are still added', async () => {
    const c = await setup({ groups: 1, ads: 1, keywords: 3 });
    await stopAfterGroups(c);
    const kws = objs('adGroupCriteria').filter((o) => o.body.keyword);
    g.account.remove(kws[0].resourceName);
    // and one that never landed
    g.account.objects.splice(g.account.objects.indexOf(kws[1]), 1);
    await approve(c);
    const live = objs('adGroupCriteria').filter((o) => o.body.keyword && !o.removed);
    assert.equal(live.length, 2, 'the removed keyword was not recreated; the one that was missing was');
    assert.ok(!live.some((o) => o.resourceName === kws[0].resourceName));
  });
  test('an ad group removed on Google is skipped, with its keywords and ads, while the rest is finished', async () => {
    const c = await setup({ groups: 2, ads: 2, keywords: 3 });
    g.account.failAt('adGroupAds', 2, 'rejected'); // stops part-way through the first ad group: one of its two ads is still missing
    await assert.rejects(() => approve(c)); g.account.clearFaults();
    const first = objs('adGroups')[0]; g.account.remove(first.resourceName);
    const adsBefore = objs('adGroupAds').filter((o) => o.body.adGroup === first.resourceName).length;
    await approve(c);
    assert.equal(objs('adGroups').filter((o) => !o.removed).length, 1);
    assert.equal(objs('adGroups').length, 2, 'the removed ad group was not created again');
    assert.equal((await reload(c)).status, 'approved');
    const survivors = objs('adGroupAds').filter((o) => o.body.adGroup !== first.resourceName);
    assert.equal(survivors.length, 2, 'the second ad group was finished');
    assert.equal(objs('adGroupAds').filter((o) => o.body.adGroup === first.resourceName).length, adsBefore, 'nothing was added to the removed ad group');
  });
  test('an ad group removed on Google in the crash window (id never saved) is not recreated either', async () => {
    const c = await setup({ groups: 2, ads: 1, keywords: 1 });
    g.account.failAt('adGroups', 1, 'lost-response'); // created, answer lost, id never saved
    await assert.rejects(() => approve(c));
    g.account.clearFaults();
    g.account.remove(objs('adGroups')[0].resourceName);
    await approve(c);
    assert.equal(objs('adGroups').length, 2, 'one removed, one created - never a second copy of the removed one');
    assert.equal(objs('adGroups').filter((o) => !o.removed).length, 1);
  });
  test('a campaign removed on Google stops the retry, creates nothing, and says so', async () => {
    const c = await setup();
    await stopAfterGroups(c);
    g.account.remove(objs('campaigns')[0].resourceName);
    const before = g.account.mutations.length;
    await assert.rejects(() => approve(c), (e) => e.statusCode === 409 && e.code === 'REMOVED_ON_GOOGLE' && /removed on Google/.test(e.message));
    assert.equal(g.account.mutations.length, before, 'nothing was sent to Google');
    const d = await reload(c);
    assert.equal(d.status, 'draft'); assert.match(d.errorMessage, /removed on Google/);
  });
  test('a campaign removed before its id was saved is recognised and not created again', async () => {
    const c = await setup();
    g.account.failAt('campaigns', 1, 'lost-response');
    await assert.rejects(() => approve(c)); g.account.clearFaults();
    g.account.remove(objs('campaigns')[0].resourceName);
    await assert.rejects(() => approve(c), (e) => e.code === 'REMOVED_ON_GOOGLE');
    assert.equal(objs('campaigns').length, 1);
  });
  test('places deleted on Google are not applied again', async () => {
    const c = await setup();
    await stopAfterGroups(c);
    for (const o of objs('campaignCriteria').filter((x) => x.body.location)) g.account.objects.splice(g.account.objects.indexOf(o), 1);
    await approve(c);
    assert.equal(objs('campaignCriteria').filter((x) => x.body.location).length, 0);
  });
});

describe('rebuilding what was removed on Google, only when the person confirms', () => {
  const objs = (path) => g.account.objects.filter((o) => o.path === path);
  const live = (path) => objs(path).filter((o) => !o.removed);
  const rebuild = (c, confirm) => b.rebuildRemoved(c.ws.org, c.ws.owner.id, c.draft, { confirm });
  const stopMidway = async (c) => { g.account.failAt('adGroupAds', 3, 'rejected'); await assert.rejects(() => approve(c)); g.account.clearFaults(); };

  test('a removed campaign: first it is shown, nothing changes; on confirmation the next approval builds it all again', async () => {
    const c = await setup(); await stopMidway(c);
    const oldCampaign = objs('campaigns')[0]; g.account.remove(oldCampaign.resourceName);
    await assert.rejects(() => approve(c), (e) => e.code === 'REMOVED_ON_GOOGLE');
    const preview = await rebuild(c, false);
    assert.equal(preview.needsConfirmation, true); assert.equal(preview.removed.campaign, true); assert.equal(preview.rebuilt, false);
    assert.equal((await reload(c)).googleCampaignId, oldCampaign.resourceName, 'the preview changed nothing');
    const done = await rebuild(c, true);
    assert.equal(done.rebuilt, true);
    await approve(c);
    const d = await reload(c);
    assert.equal(d.status, 'approved'); assert.equal(d.errorMessage, null);
    assert.notEqual(d.googleCampaignId, oldCampaign.resourceName);
    assert.equal(live('campaigns').length, 1); assert.equal(objs('campaigns').length, 2, 'the removed one stays removed');
    assert.equal(live('adGroups').filter((o) => o.body.campaign === d.googleCampaignId).length, 2);
    assert.equal(live('adGroupAds').filter((o) => live('adGroups').some((x) => x.resourceName === o.body.adGroup && x.body.campaign === d.googleCampaignId)).length, 4);
    assert.ok(d.adGroups.every((ag) => ag.googleAdGroupId && ag.ads.every((ad) => ad.googleAdId)));
  });
  test('a removed ad group is rebuilt with its keywords and ads, and the rest is not touched', async () => {
    const c = await setup();
    g.account.failAt('adGroupAds', 4, 'rejected'); // everything but the very last ad exists
    await assert.rejects(() => approve(c)); g.account.clearFaults();
    const group = objs('adGroups')[0]; g.account.remove(group.resourceName);
    const before = { campaigns: g.account.creates('campaigns'), groups: g.account.creates('adGroups'), kw: g.account.creates('adGroupCriteria'), ads: g.account.creates('adGroupAds') };
    const preview = await rebuild(c, false);
    assert.deepEqual(preview.removed.adGroups.map((x) => x.name).length, 1);
    await rebuild(c, true); await approve(c);
    assert.equal(g.account.creates('campaigns'), before.campaigns);
    assert.equal(g.account.creates('adGroups') - before.groups, 1);
    assert.equal(g.account.creates('adGroupCriteria') - before.kw, 3, 'the rebuilt ad group\'s three keywords only');
    assert.equal(g.account.creates('adGroupAds') - before.ads, 3, 'its two ads, plus the one that was still missing');
    assert.equal(live('adGroups').length, 2); assert.equal(live('adGroupAds').length, 4);
    assert.equal((await reload(c)).status, 'approved');
  });
  test('nothing removed means nothing to rebuild', async () => {
    const c = await setup(); await stopMidway(c);
    const r = await rebuild(c, true);
    assert.equal(r.rebuilt, false); assert.match(r.message, /Nothing was removed/);
  });
  test('nothing created yet means nothing to rebuild', async () => {
    const c = await setup();
    assert.equal((await rebuild(c, true)).rebuilt, false);
  });
  test('only a workspace owner can rebuild, and an approved draft cannot', async () => {
    const c = await setup(); await stopMidway(c);
    const editor = await c.ws.withRole('editor');
    await assert.rejects(() => b.rebuildRemoved(c.ws.org, editor.id, c.draft, { confirm: true }), (e) => e.statusCode === 403);
    await approve(c);
    await assert.rejects(() => rebuild(c, true), (e) => e.statusCode === 400);
  });
  test('Performance Max drafts are not rebuilt this way', async () => {
    const c = await setup({ draftVals: { advertising_channel_type: 'PERFORMANCE_MAX' } });
    await assert.rejects(() => rebuild(c, true), (e) => e.statusCode === 400 && /Performance Max/.test(e.message));
  });
  test('a rebuilt campaign applies places and the rest again, because it is a new campaign', async () => {
    const c = await setup(); await stopMidway(c);
    g.account.remove(objs('campaigns')[0].resourceName);
    await rebuild(c, true); await approve(c);
    const d = await reload(c);
    assert.ok(live('campaignCriteria').some((x) => x.body.location && x.body.campaign === d.googleCampaignId));
  });
});

describe('drafts started by the previous build (no creation record)', () => {
  const objs = (path) => g.account.objects.filter((o) => o.path === path);
  const stopMidway = async (c) => { g.account.failAt('adGroupAds', 3, 'rejected'); await assert.rejects(() => approve(c)); g.account.clearFaults(); };
  const asLegacy = (c) => h.sequelize.query('UPDATE google_campaign_drafts SET google_creation_record = NULL WHERE id = ?', { replacements: [c.draft] });

  test('places the person deleted on Google are not applied again', async () => {
    const c = await setup(); await stopMidway(c); await asLegacy(c);
    for (const o of objs('campaignCriteria').filter((x) => x.body.location)) g.account.objects.splice(g.account.objects.indexOf(o), 1);
    await approve(c);
    assert.equal(objs('campaignCriteria').filter((x) => x.body.location).length, 0);
  });
  test('callouts the person removed are not linked again', async () => {
    const c = await setup({ assets: { callouts: ['Free delivery', 'Easy returns'], structuredSnippet: null } }); await stopMidway(c); await asLegacy(c);
    for (const o of objs('campaignAssets')) o.removed = true;
    await approve(c);
    assert.equal(objs('campaignAssets').filter((o) => !o.removed).length, 0);
  });
  test('the decision is remembered if that attempt stops again', async () => {
    const c = await setup(); await stopMidway(c); await asLegacy(c);
    g.account.failAt('adGroupAds', 4, 'rejected');
    await assert.rejects(() => approve(c)); g.account.clearFaults();
    assert.equal((await reload(c)).googleCreationRecord.legacy, true);
    for (const o of objs('campaignCriteria').filter((x) => x.body.location)) g.account.objects.splice(g.account.objects.indexOf(o), 1);
    await approve(c);
    assert.equal(objs('campaignCriteria').filter((x) => x.body.location).length, 0);
  });
  test('a draft that never got as far as an ad group is still reconciled normally', async () => {
    const c = await setup();
    g.account.failAt('adGroups', 1, 'rejected');
    await assert.rejects(() => approve(c)); g.account.clearFaults(); await asLegacy(c);
    await approve(c);
    assert.ok(objs('campaignCriteria').some((x) => x.body.location));
    assert.equal(objs('adGroups').length, 2);
  });
});
