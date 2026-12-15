// A small stand-in for the parts of Google's APIs the platform reads: the OAuth token exchange and Google Ads search (GAQL). Tests state what Google reports for each ad id
// over a date range, and what the platform asked is recorded so a test can check the exact query.
const axios = require('axios');
const googleSchema = require('./googleSchema');


// ---- A stateful Google Ads account for campaign CREATION: it remembers everything created through the mutate endpoints, answers the lookups the platform
// uses to find what already exists, and can fail a write the way real networks fail ('rejected', 'never-landed', or 'lost-response' = it happened but the answer is lost).
const gaql = (q, re) => (q.match(re) || [])[1];
const unq = (v) => (v == null ? v : v.replace(/\\'/g, "'").replace(/\\\\/g, '\\'));
const makeAccount = () => {
  const acct = { objects: [], mutations: [], seq: 0, plan: [], searches: [] };
  const add = (path, body, extra = {}) => { const o = { path, body, resourceName: `customers/1234567890/${path}/${++acct.seq}`, ...extra }; acct.objects.push(o); return o; };
  const live = (path) => acct.objects.filter((o) => o.path === path && !o.removed);
  const nth = (path) => acct.mutations.filter((m) => m.path === path).length;
  const fault = (path) => { const i = acct.plan.findIndex((f) => f.path === path && f.at === nth(path)); return i >= 0 ? acct.plan[i] : null; };
  const err = (msg) => { const e = new Error(msg); e.response = { data: { error: { message: msg } } }; return e; };
  // Like Google: a campaign cannot start in the past, judged in the CUSTOMER's time zone (this fake account lives in India).
  const FAKE_TZ = 'Asia/Calcutta';
  const refusePastStart = (c) => {
    if (!c || !c.startDateTime) return;
    const nowLocal = new Date().toLocaleString('sv-SE', { timeZone: FAKE_TZ }); // yyyy-MM-dd HH:mm:ss
    if (String(c.startDateTime) < nowLocal) throw err('Trying to modify a date into the past. (field: operations.create.start_date_time)');
  };

  // SPEND SAFEGUARD. A campaign is only ever created PAUSED and never switched on by this platform; a person does that in Google Ads. Anything else would start real spending,
  // so the fake refuses it and the test that caused it fails.
  const refuseSpend = (path, body) => {
    for (const o of body.operations || []) {
      if (path === 'campaigns' && o.create && String(o.create.status || '').toUpperCase() !== 'PAUSED') throw new Error(`SPEND BLOCKED in tests: a Google campaign was created with status "${o.create.status}". This platform must create campaigns PAUSED.`);
      if (path === 'campaigns' && o.update && String(o.update.status || '').toUpperCase() === 'ENABLED') throw new Error('SPEND BLOCKED in tests: a request asked Google to ENABLE a campaign.');
    }
  };
  acct.assertAllPaused = () => {
    const bad = acct.objects.filter((o) => o.path === 'campaigns' && !o.removed && String(o.body.status || '').toUpperCase() !== 'PAUSED');
    if (bad.length) throw new Error(`SPEND SAFETY: ${bad.length} Google campaign(s) are not PAUSED.`);
  };
  acct.mutate = (path, body) => {
    refuseSpend(path, body);
    const ops = (body.operations || []).map((o) => o.create).filter(Boolean);
    acct.mutations.push({ path, ops });
    const f = fault(path);
    if (f?.mode === 'rejected') throw err(`Google rejected ${path}`);
    if (f?.mode === 'never-landed') throw new Error('socket hang up');
    const results = ops.map((c) => {
      // Google refuses a second campaign or ad group with a name already in use.
      if (path === 'campaigns') refusePastStart(c);
      if (path === 'campaigns' && live('campaigns').some((x) => x.body.name === c.name)) throw err('DUPLICATE_CAMPAIGN_NAME');
      if (path === 'adGroups' && live('adGroups').some((x) => x.body.name === c.name && x.body.campaign === c.campaign)) throw err('DUPLICATE_ADGROUP_NAME');
      if (path === 'campaignBudgets' && live('campaignBudgets').some((x) => x.body.name === c.name)) throw err('DUPLICATE_NAME');
      return { resourceName: add(path, c).resourceName };
    });
    if (f?.mode === 'lost-response') throw new Error('socket hang up');
    return { results };
  };

  const vis = (path, query) => acct.objects.filter((o) => o.path === path && (!o.removed || !/status != 'REMOVED'/.test(query)));
  const stat = (o) => (o.removed ? 'REMOVED' : 'ENABLED');
  acct.search = (query) => {
    acct.searches.push(query);
    const rn = (v) => unq(v);
    if (/FROM campaign_budget WHERE/.test(query)) {
      const name = rn(gaql(query, /campaign_budget\.name = '((?:[^'\\]|\\.)*)'/));
      return vis('campaignBudgets', query).filter((o) => o.body.name === name).map((o) => ({ campaignBudget: { resourceName: o.resourceName, status: stat(o) } }));
    }
    if (/FROM campaign WHERE campaign\.resource_name/.test(query)) {
      const rnv = rn(gaql(query, /campaign\.resource_name = '((?:[^'\\]|\\.)*)'/));
      return acct.objects.filter((o) => o.path === 'campaigns' && o.resourceName === rnv).map((o) => ({ campaign: { resourceName: o.resourceName, status: stat(o) } }));
    }
    if (/FROM campaign WHERE campaign\.name/.test(query)) {
      const name = rn(gaql(query, /campaign\.name = '((?:[^'\\]|\\.)*)'/)); const budget = rn(gaql(query, /campaign\.campaign_budget = '((?:[^'\\]|\\.)*)'/));
      const pmaxOnly = /advertising_channel_type = 'PERFORMANCE_MAX'/.test(query);
      return vis('campaigns', query).filter((o) => o.body.name === name && (!budget || o.body.campaignBudget === budget) && (!pmaxOnly || o.body.advertisingChannelType === 'PERFORMANCE_MAX')).map((o) => ({ campaign: { resourceName: o.resourceName, status: stat(o) } }));
    }
    if (/FROM campaign_criterion WHERE/.test(query)) {
      const camp = rn(gaql(query, /campaign\.resource_name = '((?:[^'\\]|\\.)*)'/));
      const all = live('campaignCriteria').filter((o) => o.body.campaign === camp);
      if (/type = 'LOCATION'/.test(query)) return all.filter((o) => o.body.location).map((o) => ({ campaignCriterion: { resourceName: o.resourceName } }));
      return all.filter((o) => o.body.negative && o.body.keyword).map((o) => ({ campaignCriterion: { keyword: { text: o.body.keyword.text, matchType: o.body.keyword.matchType } } }));
    }
    if (/FROM campaign_asset WHERE/.test(query)) {
      const camp = rn(gaql(query, /campaign\.resource_name = '((?:[^'\\]|\\.)*)'/));
      return acct.objects.filter((o) => o.path === 'campaignAssets' && o.body.campaign === camp && (!o.removed || !/status != 'REMOVED'/.test(query))).map((o) => {
        const asset = acct.objects.find((x) => x.resourceName === o.body.asset)?.body || {};
        return { campaignAsset: { resourceName: o.resourceName, fieldType: o.body.fieldType, status: o.removed ? 'REMOVED' : 'ENABLED' }, asset: { ...asset, resourceName: o.body.asset } };
      });
    }
    if (/FROM ad_group WHERE ad_group\.resource_name/.test(query)) {
      const rnv = rn(gaql(query, /ad_group\.resource_name = '((?:[^'\\]|\\.)*)'/));
      return acct.objects.filter((o) => o.path === 'adGroups' && o.resourceName === rnv).map((o) => ({ adGroup: { resourceName: o.resourceName, status: stat(o) } }));
    }
    if (/FROM ad_group WHERE/.test(query)) {
      const camp = rn(gaql(query, /ad_group\.campaign = '((?:[^'\\]|\\.)*)'/)); const name = rn(gaql(query, /ad_group\.name = '((?:[^'\\]|\\.)*)'/));
      return vis('adGroups', query).filter((o) => o.body.campaign === camp && o.body.name === name).map((o) => ({ adGroup: { resourceName: o.resourceName, status: stat(o) } }));
    }
    if (/FROM ad_group_criterion WHERE/.test(query)) {
      const group = rn(gaql(query, /ad_group\.resource_name = '((?:[^'\\]|\\.)*)'/));
      const all = vis('adGroupCriteria', query).filter((o) => o.body.adGroup === group);
      if (/type = 'USER_INTEREST'/.test(query)) {
        const all2 = acct.objects.filter((o) => o.path === 'adGroupCriteria' && o.body.adGroup === group && o.body.userInterest && (!o.removed || !/status != 'REMOVED'/.test(query)));
        return all2.map((o) => ({ adGroupCriterion: { resourceName: o.resourceName, userInterest: { userInterestCategory: o.body.userInterest.userInterestCategory } } }));
      }
      return all.filter((o) => o.body.keyword).map((o) => ({ adGroupCriterion: { keyword: { text: o.body.keyword.text, matchType: o.body.keyword.matchType } } }));
    }
    if (/FROM ad_group_ad WHERE/.test(query) && /ad_group\.resource_name/.test(query)) {
      const group = rn(gaql(query, /ad_group\.resource_name = '((?:[^'\\]|\\.)*)'/));
      return acct.objects.filter((o) => o.path === 'adGroupAds' && o.body.adGroup === group && (!o.removed || !/status != 'REMOVED'/.test(query)))
        .map((o) => ({ adGroupAd: { resourceName: o.resourceName, status: o.removed ? 'REMOVED' : (o.body.status || 'PAUSED'), ad: { finalUrls: o.body.ad.finalUrls, urlCustomParameters: o.body.ad.urlCustomParameters || [], responsiveSearchAd: { headlines: o.body.ad.responsiveSearchAd.headlines } } } }));
    }
    if (/FROM asset_group WHERE/.test(query)) {
      const camp = rn(gaql(query, /campaign\.resource_name = '((?:[^'\\]|\\.)*)'/));
      return live('assetGroups').filter((o) => o.campaign === camp).map((o) => ({ assetGroup: { resourceName: o.resourceName } }));
    }
    return [];
  };
  // Performance Max is one all-or-nothing request: a campaign, its budget and asset group exist together or not at all.
  acct.mutateAll = (body) => {
    acct.mutations.push({ path: 'googleAds', ops: body.mutateOperations || [] });
    const f = fault('googleAds');
    if (f?.mode === 'rejected') throw err('Google rejected the Performance Max request');
    if (f?.mode === 'never-landed') throw new Error('socket hang up');
    const out = [];
    let campaignRn = null; const budget = (body.mutateOperations || []).find((o) => o.campaignBudgetOperation)?.campaignBudgetOperation.create;
    const campaign = (body.mutateOperations || []).find((o) => o.campaignOperation)?.campaignOperation.create;
    if (campaign && String(campaign.status || '').toUpperCase() !== 'PAUSED') throw new Error(`SPEND BLOCKED in tests: a Performance Max campaign was created with status "${campaign.status}". This platform must create campaigns PAUSED.`);
    if (campaign) refusePastStart(campaign);
    if (campaign && live('campaigns').some((x) => x.body.name === campaign.name)) throw err('DUPLICATE_CAMPAIGN_NAME');
    // What Google requires of a retail Performance Max campaign: a Merchant Center id on the campaign, and a listing group on the asset group (and none without a Merchant Center).
    const listing = (body.mutateOperations || []).filter((o) => o.assetGroupListingGroupFilterOperation).map((o) => o.assetGroupListingGroupFilterOperation.create);
    if (campaign && campaign.shoppingSetting && !/^\d+$/.test(String(campaign.shoppingSetting.merchantId || ''))) throw err('shopping_setting.merchant_id is required and must be a number');
    if (campaign && campaign.shoppingSetting && !listing.length) throw err('A retail Performance Max asset group needs a listing group filter');
    if (campaign && !campaign.shoppingSetting && listing.length) throw err('A listing group filter needs a Merchant Center on the campaign');
    if (listing.some((l) => l.vertical !== 'SHOPPING' || l.type !== 'UNIT_INCLUDED' || !l.assetGroup)) throw err('Unsupported listing group filter');
    const b = add('campaignBudgets', budget); out.push({ campaignBudgetResult: { resourceName: b.resourceName } });
    const c = add('campaigns', { ...campaign, campaignBudget: b.resourceName }); campaignRn = c.resourceName; out.push({ campaignResult: { resourceName: c.resourceName } });
    const g = add('assetGroups', {}, { campaign: campaignRn }); out.push({ assetGroupResult: { resourceName: g.resourceName } });
    if (f?.mode === 'lost-response') throw new Error('socket hang up');
    return { mutateOperationResponses: out };
  };
  // What a person does directly in Google Ads between two attempts.
  acct.find = (resourceName) => acct.objects.find((o) => o.resourceName === resourceName);
  // Removing a campaign or ad group removes what is inside it, as Google does.
  acct.remove = (resourceName) => {
    acct.find(resourceName).removed = true;
    for (const o of acct.objects) {
      if ((o.body?.campaign === resourceName) || (o.body?.adGroup === resourceName)) acct.remove(o.resourceName);
    }
  };
  acct.failAt = (path, at, mode) => { acct.plan.push({ path, at, mode }); };
  acct.clearFaults = () => { acct.plan = []; };
  acct.count = (path) => live(path).length;
  acct.creates = (path) => acct.mutations.filter((m) => m.path === path).reduce((n, m) => n + m.ops.length, 0);
  return acct;
};

const create = () => {
  const account = makeAccount();
  const state = { queries: [], ads: {}, failFor: new Set(), campaignDaily: [], failDaily: false, existingActions: [], actionUpdates: [], usedNames: new Set(), uploads: [], uploadPlan: [], seenOrders: new Set(), trackingStatus: null, conversionCustomer: null, conversionMutateFails: false, merchantLinks: [], merchantFails: false, timeZoneFails: false };
  const origPost = axios.post;
  const sandbox = { testAccount: true };
  axios.post = async (url, body, opts = {}) => {
    if (String(url).includes('oauth2.googleapis.com/token')) return { data: { access_token: 'fake-google-token' } };
    // Every request to the Google Ads API is checked against Google's own published definitions (field names, enum values, shapes, GAQL fields) before the fake answers.
    // A request Google would not understand fails the test here, with the exact field named.
    if (String(url).includes('googleads.googleapis.com')) {
      const issues = googleSchema.checkRequest(url, body);
      if (issues.length) throw new Error(`GOOGLE SCHEMA: this request does not match Google's ${googleSchema.version} Ads API definitions:\n  - ${issues.join('\n  - ')}`);
    }
    // The live sandbox check asks Google whether this is a test account, removes the campaign it made, and reads campaign + ads back by campaign.
    // The Merchant Center accounts linked to the Google Ads account: state.merchantLinks = [{ id: '5551234' }] (a link names no Merchant Center, only its id); state.merchantFails makes the read error.
    if (String(url).endsWith('googleAds:search') && /FROM product_link/.test(body?.query || '')) {
      if (state.merchantFails) { const err = new Error('Google is down'); err.response = { data: { error: { message: 'Google is down' } } }; throw err; }
      return { data: { results: (state.merchantLinks || []).map((l) => ({ productLink: { merchantCenter: { merchantCenterId: l.id } } })) } };
    }
    // The account's time zone (and name and currency), as the approval reads them when they were never saved. state.timeZoneFails makes the read error.
    if (String(url).endsWith('googleAds:search') && /SELECT customer\.time_zone/.test(body?.query || '')) {
      state.queries.push(body.query);
      if (state.timeZoneFails) { const e = new Error('Google is down'); e.response = { data: { error: { message: 'Google is down' } } }; throw e; }
      return { data: { results: [{ customer: { timeZone: 'Asia/Calcutta', descriptiveName: 'Berce', currencyCode: 'INR' } }] } };
    }
    if (String(url).endsWith('googleAds:search') && /FROM customer LIMIT 1/.test(body?.query || '')) return { data: { results: [{ customer: { id: '1234567890', descriptiveName: 'Fake test client', currencyCode: 'INR', testAccount: sandbox.testAccount } }] } };
    if (/campaigns:mutate$/.test(String(url)) && (body?.operations || []).some((o) => o.remove)) { for (const o of body.operations) if (o.remove) { account.mutations.push({ path: 'campaigns:remove', ops: [o] }); account.remove(o.remove); } return { data: { results: body.operations.map((o) => ({ resourceName: o.remove })) } }; }
    if (String(url).endsWith('googleAds:search') && /FROM ad_group_ad WHERE campaign\.resource_name/.test(body?.query || '')) {
      const camp = (body.query.match(/campaign\.resource_name = '([^']*)'/) || [])[1];
      const groups = account.objects.filter((o) => o.path === 'adGroups' && o.body.campaign === camp).map((o) => o.resourceName);
      return { data: { results: account.objects.filter((o) => o.path === 'adGroupAds' && !o.removed && groups.includes(o.body.adGroup)).map((o) => ({ adGroupAd: { status: o.body.status || 'PAUSED' } })) } };
    }
    if (String(url).endsWith('googleAds:search') && /SELECT campaign\.id, campaign\.name, campaign\.status FROM campaign WHERE campaign\.resource_name/.test(body?.query || '')) {
      const rnv = (body.query.match(/campaign\.resource_name = '([^']*)'/) || [])[1];
      return { data: { results: account.objects.filter((o) => o.path === 'campaigns' && o.resourceName === rnv).map((o) => ({ campaign: { name: o.body.name, status: o.removed ? 'REMOVED' : o.body.status } })) } };
    }
    // ---- conversion tracking: what the account reports, the conversion actions it holds, and imported (offline) conversions
    if (String(url).endsWith('googleAds:search') && /FROM customer$/.test((body?.query || '').trim()) && /conversion_tracking_status/.test(body?.query || '')) {
      return { data: { results: [{ customer: { conversionTrackingSetting: { conversionTrackingStatus: state.trackingStatus || 'CONVERSION_TRACKING_MANAGED_BY_SINGLE_ACCOUNT', googleAdsConversionCustomer: state.conversionCustomer || 'customers/1234567890' } } }] } };
    }
    if (String(url).endsWith('googleAds:search') && /FROM conversion_action/.test(body?.query || '') && !/tag_snippets/.test(body?.query || '')) {
      const rows = [...state.existingActions, ...account.objects.filter((o) => o.path === 'conversionActions' && !o.removed).map((o) => ({ resourceName: o.resourceName, id: o.resourceName.split('/').pop(), ...o.body }))];
      return { data: { results: rows.map((a) => ({ conversionAction: { id: a.id, resourceName: a.resourceName, name: a.name, category: a.category, type: a.type, origin: a.origin || 'UPLOAD', primaryForGoal: a.primaryForGoal !== false, status: 'ENABLED', valueSettings: a.valueSettings || {} } })) } };
    }
    if (String(url).endsWith('googleAds:search') && /FROM customer WHERE segments\.date/.test(body?.query || '') && /conversion_action/.test(body?.query || '')) return { data: { results: [] } };
    if (/\/customers\/[^/]+\/conversionActions:mutate$/.test(String(url))) {
      if (state.conversionMutateFails) { const e = new Error('Google rejected the conversion action'); e.response = { status: 400, data: { error: { message: 'Google rejected the conversion action' } } }; throw e; }
      const results = [];
      for (const o of body.operations || []) {
        if (o.create) {
          if (account.objects.some((x) => x.path === 'conversionActions' && !x.removed && x.body.name === o.create.name) || state.existingActions.some((x) => x.name === o.create.name) || state.usedNames.has(o.create.name)) {
            const e = new Error('DUPLICATE_NAME'); e.response = { status: 400, data: { error: { message: 'duplicate', details: [{ errors: [{ errorCode: { conversionActionError: 'DUPLICATE_NAME' } }] }] } } }; throw e;
          }
          const obj = { path: 'conversionActions', body: { ...o.create }, resourceName: `customers/1234567890/conversionActions/${++account.seq + 5000}` };
          account.objects.push(obj); account.mutations.push({ path: 'conversionActions', ops: [o.create] }); results.push({ resourceName: obj.resourceName });
        } else if (o.update) {
          if (state.primaryUpdateFails) { const e = new Error('Google rejected the change'); e.response = { status: 403, data: { error: { message: 'The caller does not have permission' } } }; throw e; }
          if (state.primaryUpdateIgnored) { state.actionUpdates.push(o.update); results.push({ resourceName: o.update.resourceName }); continue; }
          const found = account.objects.find((x) => x.resourceName === o.update.resourceName) || state.existingActions.find((x) => x.resourceName === o.update.resourceName);
          if (found) { if (found.body) Object.assign(found.body, o.update); else Object.assign(found, o.update); }
          state.actionUpdates.push(o.update); results.push({ resourceName: o.update.resourceName });
        }
      }
      return { data: { results } };
    }
    if (/\/customers\/([^/]+):uploadClickConversions$/.test(String(url))) {
      state.uploads.push({ url: String(url), customerId: String(url).match(/customers\/([^/:]+):/)[1], body, headers: opts.headers });
      const planned = state.uploadPlan.shift();
      if (planned === 'network') throw new Error('socket hang up');
      if (planned && planned.http) { const e = new Error('HTTP ' + planned.http.status); e.response = { status: planned.http.status, data: planned.http.data }; throw e; }
      const conv = body.conversions[0];
      const key = `${conv.conversionAction}|${conv.orderId}`;
      const codes = planned && planned.codes ? planned.codes : (state.seenOrders.has(key) ? ['DUPLICATE_ORDER_ID'] : []);
      if (codes.length) return { data: { partialFailureError: { code: 3, message: planned?.message || 'Request contains an invalid argument.', details: [{ errors: codes.map((c) => ({ errorCode: { conversionUploadError: c }, message: planned?.message || `conversion upload error ${c}` })) }] }, results: [{}] } };
      state.seenOrders.add(key);
      return { data: { results: [{ conversionAction: conv.conversionAction, conversionDateTime: conv.conversionDateTime }] } };
    }
    const mm = String(url).match(/\/customers\/[^/]+\/(\w+):mutate$/);
    if (mm && mm[1] === 'googleAds') return { data: account.mutateAll(body) };
    if (mm && ['campaignBudgets', 'campaigns', 'campaignCriteria', 'assets', 'campaignAssets', 'adGroups', 'adGroupCriteria', 'adGroupAds'].includes(mm[1])) return { data: account.mutate(mm[1], body) };
    if (String(url).endsWith('geoTargetConstants:suggest')) return { data: { geoTargetConstantSuggestions: [{ geoTargetConstant: { resourceName: 'geoTargetConstants/2356', targetType: 'Country', status: 'ENABLED' } }] } };
    if (String(url).endsWith('googleAds:search') && /FROM user_interest WHERE/.test(body?.query || '')) {
      const name = (body.query.match(/LIKE '%((?:[^'\\]|\\.)*)%'/) || [])[1] || '';
      return { data: { results: [{ userInterest: { resourceName: `customers/1234567890/userInterests/${name.replace(/[^a-z0-9]/gi, '').toLowerCase()}`, name } }] } };
    }
    if (String(url).endsWith('googleAds:search') && /FROM (campaign_budget|campaign|campaign_criterion|campaign_asset|ad_group|ad_group_criterion|ad_group_ad|asset_group) WHERE/.test(body?.query || '') && !/segments\.date/.test(body?.query || '') && !/ad_group_ad\.ad\.id IN/.test(body?.query || '')) {
      return { data: { results: account.search(body.query) } };
    }
    if (String(url).endsWith('googleAds:search')) {
      const query = body?.query || '';
      state.queries.push(query);
      if (/FROM campaign WHERE segments\.date BETWEEN/.test(query)) {
        if (state.failDaily) { const err = new Error('Google is down'); err.response = { data: { error: { message: 'Google is down' } } }; throw err; }
        const [, since, until] = query.match(/BETWEEN '([\d-]+)' AND '([\d-]+)'/);
        return { data: { results: state.campaignDaily.filter((d) => d.date >= since && d.date <= until).map((d) => ({ campaign: { id: String(d.googleCampaignId) }, segments: { date: d.date }, metrics: { costMicros: String(Math.round((d.spend || 0) * 1e6)), impressions: String(d.impressions || 0), clicks: String(d.clicks || 0), conversions: String(d.conversions || 0), conversionsValue: String(d.revenue || 0) } })) } };
      }
      const ids = ((query.match(/ad_group_ad\.ad\.id IN \(([^)]*)\)/) || [])[1] || '').split(',').map((x) => x.trim()).filter(Boolean);
      if (ids.some((id) => state.failFor.has(id))) { const err = new Error('Google is down'); err.response = { data: { error: { message: 'Google is down' } } }; throw err; }
      const results = [];
      for (const id of ids) {
        const d = state.ads[id];
        if (!d) continue;
        // spread across two days so summing is exercised
        for (const part of [0.4, 0.6]) results.push({ adGroupAd: { ad: { id } }, metrics: { impressions: String(Math.round(d.impressions * part)), clicks: String(Math.round(d.clicks * part)), costMicros: String(Math.round((d.cost || 10) * 1e6 * part)), conversions: String((d.conversions || 0) * part) } });
      }
      return { data: { results } };
    }
    return origPost(url, body, opts);
  };
  return { account, state, sandbox, restore: () => { axios.post = origPost; }, daily: (rows) => { state.campaignDaily = rows; }, report: (googleAdId, d) => { state.ads[String(googleAdId)] = d; }, fail: (googleAdId) => state.failFor.add(String(googleAdId)) };
};

module.exports = { create };
