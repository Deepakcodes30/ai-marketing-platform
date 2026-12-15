// A Google draft shows the ACCOUNT's own currency: when it was never saved (the details read failed while connecting) it is read from Google now, never called "USD".
// Google is the in-memory fake.
const h = require('../helpers/db');
const fakeGoogle = require('../helpers/fakeGoogle');
const { test, describe, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const ai = require('../../src/services/ai');
const { encrypt } = require('../../src/utils/tokenEncryption.util');
const b = require('../../src/services/googleCampaignBuilder.service');

let g;
const realGen = ai.generateText;
afterEach(() => { if (g) g.restore(); g = null; ai.generateText = realGen; });
after(() => h.sequelize.close());

const q = async (sql, rep = []) => (await h.sequelize.query(sql, { replacements: rep }))[0];

const generate = async ({ account = {}, fail = false } = {}) => {
  const ws = await h.makeWorkspace();
  await q("UPDATE organizations SET country = 'India' WHERE id = ?", [ws.org]);
  const acct = await h.row('google_ad_accounts', { organization_id: ws.org, connected_by_user_id: ws.owner.id, status: 'connected', google_customer_id: '1234567890', refresh_token: encrypt('refresh'), ...account });
  g = fakeGoogle.create(); g.state.timeZoneFails = fail;
  ai.generateText = async ({ system, prompt }) => {
    if (/Google Ads campaign planner|campaign planner/i.test(system || '') && !/Write exactly one ad group/.test(prompt || '')) {
      return JSON.stringify({ recommendedChannelType: 'SEARCH', adGroupStructure: 'One', budgetAllocation: [{ label: 'Non-brand', percentage: 100 }], keywordGroups: [], adCopyStrategy: 'Match', testingStrategy: 'Two', reasoning: 'r' });
    }
    const themes = [...String(prompt).matchAll(/^- ([^:\n]+): /gm)].map((m) => m[1]);
    return JSON.stringify({
      campaignName: 'Account details', decisionReasoning: { objectiveWhy: 'o', audienceWhy: 'a', creativeWhy: 'c', budgetWhy: 'b', risks: [] },
      adGroups: themes.map((name) => ({ name, headlines: ['Waterproof laptop bags', 'Free delivery in India', 'Shop the Roam range'], descriptions: ['Keep your laptop dry on every commute.', 'Designed in India, built to last.'] })),
    });
  };
  const run = () => b.generateDraft(ws.org, ws.owner.id, {
    adAccountId: acct, goalDescription: 'Get visits for our laptop backpacks', budgetAmount: 1000, containsEuPoliticalAdvertising: false, businessGoal: 'TRAFFIC', finalUrl: 'https://shop.test/',
    endDate: new Date(Date.now() + 14 * 86400000).toISOString(), campaignType: 'SEARCH', locationTargeting: { mode: 'COUNTRIES', presence: 'PRESENCE_OR_INTEREST', targets: [{ id: 2356 }] }, seedKeywords: ['waterproof laptop backpack', 'laptop backpack india'],
  });
  return { ws, acct, run };
};
const accountRow = async (id) => (await q('SELECT name, currency_code, time_zone FROM google_ad_accounts WHERE id = ?', [id]))[0];
const detailQueries = () => g.state.queries.filter((x) => /SELECT customer\.time_zone/.test(JSON.stringify(x))).length;

describe('a Google draft uses the account\'s real currency', () => {
  test('an account with no saved currency, time zone or name: they are read from Google and saved, and the draft is in INR, not USD', async () => {
    const { acct, run } = await generate();
    const draft = await run();
    assert.equal(draft.currency, 'INR');
    assert.deepEqual(await accountRow(acct), { name: 'Berce', currency_code: 'INR', time_zone: 'Asia/Calcutta' });
    assert.equal(detailQueries(), 1);
  });
  test('an account that already has them is not asked again, and its own currency is kept', async () => {
    const { acct, run } = await generate({ account: { currency_code: 'EUR', time_zone: 'Europe/Paris', name: 'Shop' } });
    const draft = await run();
    assert.equal(draft.currency, 'EUR');
    assert.equal(detailQueries(), 0);
    assert.deepEqual(await accountRow(acct), { name: 'Shop', currency_code: 'EUR', time_zone: 'Europe/Paris' });
  });
  test('if Google cannot be read and no currency is saved, the draft is refused (retryable) instead of guessing USD', async () => {
    const { ws, run } = await generate({ fail: true });
    await assert.rejects(() => run(), (e) => e.statusCode === 502 && /currency/.test(e.message));
    assert.equal((await q('SELECT COUNT(*) AS n FROM google_campaign_drafts WHERE organization_id = ?', [ws.org]))[0].n, 0);
    g.state.timeZoneFails = false;
    assert.equal((await run()).currency, 'INR');
  });
  test('an account with a saved currency but nothing else still works when Google is down', async () => {
    const { run } = await generate({ account: { currency_code: 'INR' }, fail: true });
    assert.equal((await run()).currency, 'INR');
  });
});
