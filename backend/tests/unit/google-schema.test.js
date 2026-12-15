require('../helpers/env');
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const axios = require('axios');
const g = require('../helpers/googleSchema');
const schema = require('../fixtures/google-ads-schema.json');
const env = require('../../src/config/env');
const pmax = require('../../src/services/googlePerformanceMax.service');
const dates = require('../../src/utils/googleDates.util');

// What these tests are: every request this platform builds for the Google Ads API is compared with Google's OWN published definitions
// (tests/fixtures/google-ads-schema.json, built from github.com/googleapis/googleapis by scripts/build-google-schema.js). They prove Google would UNDERSTAND the
// request: real field names, real enum values, the right shapes. They cannot prove Google's business rules (minimum budgets, policy review): only a real account can.
const U = 'https://googleads.googleapis.com/v25/customers/1/';
const check = (service, operations) => g.checkRequest(`${U}${service}:mutate`, { operations });
const search = (query) => g.checkRequest(`${U}googleAds:search`, { query });

describe('the definitions match what the platform talks to', () => {
  test('the bundled definitions are for the API version the platform is configured to use', () => {
    assert.equal(schema.version, env.google.adsApiVersion, `GOOGLE_ADS_API_VERSION is ${env.google.adsApiVersion} but the bundled definitions are ${schema.version}. Rebuild them: node scripts/build-google-schema.js <googleapis checkout> ${env.google.adsApiVersion}`);
  });
  test('the definitions contain the parts the platform uses', () => {
    for (const m of ['resources.Campaign', 'resources.CampaignBudget', 'resources.AdGroup', 'resources.AdGroupAd', 'resources.AssetGroup', 'services.CampaignOperation', 'services.MutateOperation']) assert.ok(schema.messages[`${schema.package}.${m}`], m);
  });
});

describe('the checker catches what Google would refuse', () => {
  test('a correct Search campaign request passes', () => {
    assert.deepEqual(check('campaigns', [{ create: { name: 'x', status: 'PAUSED', advertisingChannelType: 'SEARCH', campaignBudget: 'customers/1/campaignBudgets/2', manualCpc: {}, networkSettings: { targetGoogleSearch: true }, startDateTime: '2030-01-01 00:00:00', endDateTime: '2030-02-01 23:59:59' } }]), []);
  });
  test('the removed start and end date fields are refused (the v25 change)', () => {
    const out = check('campaigns', [{ create: { name: 'x', status: 'PAUSED', startDate: '2030-01-01', endDate: '2030-02-01' } }]);
    assert.match(out.join('\n'), /no field "startDate"/);
    assert.match(out.join('\n'), /no field "endDate"/);
  });
  test('a misspelled field gets a suggestion', () => assert.match(check('campaigns', [{ create: { name: 'x', statuz: 'PAUSED' } }])[0], /Did you mean "status"/));
  test('an enum value Google does not define is refused, and the real ones are listed', () => assert.match(check('campaigns', [{ create: { name: 'x', status: 'PAUSE' } }])[0], /ENABLED, PAUSED, REMOVED/));
  test('UNSPECIFIED is never usable', () => assert.match(check('campaigns', [{ create: { name: 'x', status: 'UNSPECIFIED' } }])[0], /not a usable value/));
  test('a value of the wrong kind is refused', () => {
    assert.match(check('campaigns', [{ create: { name: 'x', networkSettings: { targetGoogleSearch: 'yes' } } }])[0], /true or false/);
    assert.match(check('campaignBudgets', [{ create: { name: 'b', amountMicros: 'lots' } }])[0], /whole number/);
    assert.deepEqual(check('campaignBudgets', [{ create: { name: 'b', amountMicros: '5000000', explicitlyShared: false } }]), [], 'int64 as text is how Google sends it');
  });
  test('two alternatives set together are refused', () => assert.match(check('campaigns', [{ create: { name: 'x', manualCpc: {}, maximizeConversions: {} } }])[0], /only one of/));
  test('a field Google computes itself is refused', () => assert.match(check('campaigns', [{ create: { name: 'x', id: '5' } }])[0], /output-only/));
  test('a resource name of the wrong kind is refused', () => assert.match(check('campaigns', [{ create: { name: 'x', campaignBudget: 'customers/1/campaigns/2' } }])[0], /expects a CampaignBudget name/));
  test('an update must list what it changes, and only changeable fields', () => {
    const rn = 'customers/1/campaigns/2';
    assert.deepEqual(check('campaigns', [{ update: { resourceName: rn, status: 'PAUSED' }, updateMask: 'status' }]), []);
    assert.match(check('campaigns', [{ update: { resourceName: rn, status: 'PAUSED', name: 'n' }, updateMask: 'status' }])[0], /silently NOT change/);
    assert.match(check('campaigns', [{ update: { resourceName: rn, advertisingChannelType: 'SEARCH' }, updateMask: 'advertisingChannelType' }])[0], /immutable/);
    assert.match(check('campaigns', [{ update: { resourceName: rn }, updateMask: 'nope' }])[0], /no field "nope"/);
  });
  test('a remove must name a resource of the right kind', () => {
    assert.deepEqual(check('campaigns', [{ remove: 'customers/1/campaigns/2' }]), []);
    assert.match(check('campaigns', [{ remove: 'customers/1/adGroups/2' }])[0], /expects a Campaign name/);
  });
  test('GAQL: unknown fields, and enum values that do not exist, are refused', () => {
    assert.deepEqual(search("SELECT campaign.id, metrics.clicks, segments.date FROM campaign WHERE campaign.status != 'REMOVED' AND segments.date BETWEEN '2026-01-01' AND '2026-01-02'"), []);
    const out = search("SELECT campaign.idd, metrics.clickz FROM campaign WHERE campaign.status = 'GONE'").join('\n');
    assert.match(out, /Did you mean "id"/);
    assert.match(out, /Did you mean "clicks"/);
    assert.match(out, /"GONE" is not a value of campaign.status/);
    assert.match(search('SELECT campaign.id FROM campaigns').join('\n'), /not a Google Ads resource/);
  });
  test('field names inside quoted text are not mistaken for fields', () => assert.deepEqual(search("SELECT campaign.id FROM campaign WHERE campaign.name = 'a.b not.afield'"), []));
});

describe('what the platform actually builds', () => {
  const ops = (o = {}) => pmax.buildPerformanceMaxOperations({
    customerId: '123', draft: { name: 'Test', finalUrl: 'https://example.com', biddingFocus: 'CONVERSIONS', ...o.draft },
    assetGroup: { name: 'AG', finalUrl: 'https://example.com', headlines: ['a', 'b', 'c'], longHeadlines: ['l'], descriptions: ['d', 'e'], businessName: 'Biz' },
    budgetMicros: 50_000_000, startDate: '2030-01-01', endDate: '2030-02-01', locationPlan: { legacy: 'geoTargetConstants/2356' }, languageConstant: 'languageConstants/1000', images: { landscape: ['aGVsbG8='], square: ['aGVsbG8='], logo: 'aGVsbG8=' }, ...o,
  }).operations;
  for (const [label, o] of [['conversions focus', {}], ['conversion value focus', { draft: { biddingFocus: 'CONVERSION_VALUE' } }], ['URL expansion off', { draft: { urlExpansionOptOut: true } }], ['URL expansion on', { draft: { urlExpansionOptOut: false } }]]) {
    test(`Performance Max request (${label}) matches Google's definitions`, () => {
      const out = [];
      g.checkMutate('googleAds', { mutateOperations: ops(o) }, out);
      assert.deepEqual(out, []);
    });
  }
  test('the Performance Max campaign carries date-times in the v25 form, not the removed date fields', () => {
    const c = ops().find((x) => x.campaignOperation).campaignOperation.create;
    assert.equal(c.startDateTime, '2030-01-01 00:00:00');
    assert.equal(c.endDateTime, '2030-02-01 23:59:59');
    assert.equal(c.startDate, undefined);
    assert.equal(c.endDate, undefined);
  });
  test('every GAQL query written in the source uses only fields and enum values Google v25 defines', () => {
    const base = path.join(__dirname, '../../src');
    const files = [];
    (function walk(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) { if (!/migrations|seeders/.test(p)) walk(p); } else if (p.endsWith('.js')) files.push(p); } }(base));
    const heads = new Set(['metrics', 'segments', ...Object.keys(schema.messages).filter((n) => n.startsWith(`${schema.package}.resources.`) && !n.slice(`${schema.package}.resources.`.length).includes('.')).map((n) => n.slice(`${schema.package}.resources.`.length).replace(/([A-Z])/g, '_$1').toLowerCase().replace(/^_/, ''))]);
    let scanned = 0; const problems = [];
    for (const f of files) {
      const s = fs.readFileSync(f, 'utf8');
      for (const re of [/`\s*SELECT\b[^`]*`/g, /'\s*SELECT\b[^'\n]*'/g, /"\s*SELECT\b[^"\n]*"/g]) {
        for (const m of s.matchAll(re)) {
          const q = m[0].slice(1, -1).replace(/\$\{[^}]*\}/g, '0').replace(/\\'/g, "'");
          const fields = (/^\s*SELECT\s+([\s\S]*?)\s+FROM\s/i.exec(q) || [])[1] || '';
          const first = (fields.match(/[a-z][a-z0-9_]*(?=\.)/) || [])[0];
          if (!first || !heads.has(first)) continue; // SQL (own database), not GAQL
          scanned += 1;
          const out = []; g.checkGaql(q, out);
          if (out.length) problems.push(`${path.relative(base, f)}: ${q.replace(/\s+/g, ' ').slice(0, 140)}\n    ${out.join('\n    ')}`);
        }
      }
    }
    assert.ok(scanned >= 40, `expected to find the platform's GAQL queries, found ${scanned}`);
    assert.deepEqual(problems, []);
  });
});

describe('the other requests the platform sends to Google', () => {
  const aiMax = require('../../src/services/googleAiMax.service');
  const extras = require('../../src/services/googlePmaxExtras.service');
  // Runs a function that takes injected post/mutate callers, records what it would send, and checks every request.
  const recorded = async (run) => {
    const sent = [];
    const mutate = async (service, operations) => { sent.push({ service, body: { operations } }); return { results: [{ resourceName: 'customers/1/campaigns/2' }] }; };
    const post = async (body) => { sent.push({ service: 'googleAds', body, search: !!body.query }); return { results: [{ campaign: { id: '2', aiMaxSetting: { enableAiMax: false }, assetAutomationSettings: [] } }], mutateOperationResponses: [] }; };
    try { await run({ post, mutate }); } catch { /* a read-back mismatch from the stub is fine: only what was SENT matters here */ }
    return sent;
  };
  const problemsIn = (sent) => sent.flatMap((r) => (r.search ? g.checkRequest(`${U}googleAds:search`, r.body) : r.service === 'googleAds' ? g.checkRequest(`${U}googleAds:mutate`, r.body) : g.checkRequest(`${U}${r.service}:mutate`, r.body)));
  test('AI Max settings updates (campaign and ad groups, with their masks) match Google\'s definitions', async () => {
    const intent = aiMax.MATCHING_OFF_INTENTS[0];
    const sent = await recorded(({ post, mutate }) => aiMax.configureAiMax({ post, mutate, customerId: '1', campaignResourceName: 'customers/1/campaigns/2', adGroups: [{ resourceName: 'customers/1/adGroups/3', intent, name: 'g' }], choice: { enabled: true, textCustomization: true, finalUrlExpansion: false } }));
    assert.ok(sent.some((r) => r.service === 'campaigns') && sent.some((r) => r.service === 'adGroups'), 'it should have updated the campaign and the ad group');
    assert.deepEqual(problemsIn(sent), []);
  });
  test('asset automation correction and audience signals match Google\'s definitions', async () => {
    const wanted = [{ assetAutomationType: 'TEXT_ASSET_AUTOMATION', assetAutomationStatus: 'OPTED_OUT' }, { assetAutomationType: 'GENERATE_ENHANCED_YOUTUBE_VIDEOS', assetAutomationStatus: 'OPTED_OUT' }];
    const sent = [
      ...await recorded(({ post, mutate }) => extras.verifyAutomation({ post, mutate, customerId: '1', campaignResourceName: 'customers/1/campaigns/2', wanted })),
      ...await recorded(({ post }) => extras.applyAudienceSignals({ post, describeError: String, assetGroupResourceName: 'customers/1/assetGroups/4', audiences: [{ resourceName: 'customers/1/audiences/5', name: 'a' }] })),
    ];
    assert.ok(sent.some((r) => r.service === 'campaigns') && sent.some((r) => r.service === 'googleAds' && !r.search));
    assert.deepEqual(problemsIn(sent), []);
  });
  test('the budget, ad pause and negative keyword changes the optimizer and search-term review make match Google\'s definitions', () => {
    assert.deepEqual(check('adGroupAds', [{ update: { resourceName: 'customers/1/adGroupAds/3~4', status: 'PAUSED' }, updateMask: 'status' }]), []);
    assert.deepEqual(check('campaignBudgets', [{ update: { resourceName: 'customers/1/campaignBudgets/5', amountMicros: 60000000 }, updateMask: 'amount_micros' }]), []);
    assert.deepEqual(check('adGroupCriteria', [{ create: { adGroup: 'customers/1/adGroups/3', status: 'ENABLED', negative: true, keyword: { text: 'free', matchType: 'EXACT' } } }]), []);
  });
});

describe('the queries used to find accounts under a manager', () => {
  test('the account lookup and the client listing use fields Google defines', () => {
    assert.deepEqual(search('SELECT customer.descriptive_name, customer.currency_code, customer.time_zone, customer.manager FROM customer LIMIT 1'), []);
    assert.deepEqual(search('SELECT customer_client.id, customer_client.descriptive_name, customer_client.currency_code, customer_client.time_zone, customer_client.manager, customer_client.status FROM customer_client WHERE customer_client.level > 0'), []);
    assert.ok(search('SELECT customer_client.idd FROM customer_client').length > 0, 'a misspelled field is still caught');
  });
});

describe('the test double for Google now refuses requests Google would not understand', () => {
  test('a request with the removed date fields fails the test that sent it', async () => {
    const fakeGoogle = require('../helpers/fakeGoogle');
    const fake = fakeGoogle.create();
    try {
      await assert.rejects(() => axios.post(`${U}campaigns:mutate`, { operations: [{ create: { name: 'x', status: 'PAUSED', startDate: '2030-01-01' } }] }), /GOOGLE SCHEMA[\s\S]*startDate/);
      const before = g.stats.requests;
      await axios.post(`${U}campaigns:mutate`, { operations: [{ create: { name: 'x', status: 'PAUSED', startDateTime: '2030-01-01 00:00:00' } }] });
      assert.equal(g.stats.requests, before + 1);
    } finally { fake.restore(); }
  });
});

describe('campaign dates in the v25 form', () => {
  test('start and end are date-times at the start and end of the day', () => {
    assert.equal(dates.startDateTime('2030-01-01'), '2030-01-01 00:00:00');
    assert.equal(dates.endDateTime('2030-02-01'), '2030-02-01 23:59:59');
  });
  test('"today" is the customer\'s today, which can differ from UTC', () => {
    const at = Date.parse('2026-11-25T20:00:00Z'); // 01:30 on the 26th in India, still the 25th in UTC and in New York
    assert.equal(dates.todayInTimeZone('Asia/Calcutta', at), '2026-11-26');
    assert.equal(dates.todayInTimeZone('America/New_York', at), '2026-11-25');
    assert.equal(dates.todayInTimeZone(null, at), '2026-11-25');
    assert.equal(dates.todayInTimeZone('Not/AZone', at), '2026-11-25', 'an unknown zone falls back to UTC instead of failing');
  });
  test('the start is a few minutes from now in the customer\'s zone, never earlier today (the case that failed just after midnight in India)', () => {
    const now = Date.parse('2026-12-15T19:28:00Z'); // 00:58 on the 16th in India, still the 15th in UTC
    assert.equal(dates.startNowInTimeZone('Asia/Calcutta', now), '2026-12-16 01:08:00');
    assert.equal(dates.startNowInTimeZone('Asia/Calcutta', Date.parse('2026-12-15T18:20:00Z')), '2026-12-16 00:00:00', 'midnight is 00, never 24');
    assert.equal(dates.startNowInTimeZone('America/New_York', now), '2026-12-15 14:38:00');
    assert.throws(() => dates.startNowInTimeZone('Not/AZone', now), 'an unknown zone is refused, never guessed');
  });
  test('a time zone is only valid when it is a real one', () => {
    assert.equal(dates.isValidTimeZone('Asia/Calcutta'), true); assert.equal(dates.isValidTimeZone('Not/AZone'), false); assert.equal(dates.isValidTimeZone(null), false); assert.equal(dates.isValidTimeZone(''), false);
  });
});
