// The campaign review opens each link the ads (and sitelinks) send people to, and says which do not load. The visit is a stand-in that answers from a table.
const h = require('../helpers/db');
const { start } = require('../helpers/http');
const { test, describe, before, after, afterEach, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { encrypt } = require('../../src/utils/tokenEncryption.util');
const pc = require('../../src/services/pageCheck.service');

let srv; let visits; let table;
before(async () => { srv = await start(); });
after(async () => { pc.useProbe(null); await srv.close(); await h.sequelize.close(); });
beforeEach(() => {
  visits = []; table = {};
  pc.useProbe(async (u) => { visits.push(u); const a = table[u]; return a === undefined ? { status: 200, finalUrl: u } : typeof a === 'number' ? { status: a, finalUrl: u } : a; });
});
afterEach(() => pc.useProbe(null));

const q = async (sql, rep = []) => (await h.sequelize.query(sql, { replacements: rep }))[0];
const landing = (r) => r.json.data.scorecard.items.filter((i) => i.area === 'landing');
const warns = (r) => landing(r).filter((i) => i.level === 'warn');

const metaWorld = async ({ links = [null, null] } = {}) => {
  const ws = await h.makeWorkspace();
  const basics = await h.makeMetaBasics(ws.org, ws.owner.id);
  await q("UPDATE organizations SET website = 'https://shop.test' WHERE id = ?", [ws.org]);
  const draft = await h.makeMetaDraft({ org: ws.org, owner: ws.owner, basics, sets: 1, ads: links.length, vals: { objective: 'OUTCOME_TRAFFIC' } });
  const ids = (await q('SELECT a.id FROM campaign_draft_ads a JOIN campaign_draft_ad_sets s ON s.id = a.campaign_draft_ad_set_id WHERE s.campaign_draft_id = ? ORDER BY a.id', [draft])).map((x) => x.id);
  for (let i = 0; i < ids.length; i++) await q('UPDATE campaign_draft_ads SET destination_url = ? WHERE id = ?', [links[i], ids[i]]);
  return { ws, draft };
};
const reviewMeta = (c) => srv.call('GET', `/organizations/${c.ws.org}/campaign-drafts/${c.draft}/review`, { token: c.ws.owner.token });

describe('Meta: each ad link is opened and the review says which do not load', () => {
  test('links that open pass, each address is opened once, and the content limit is still stated', async () => {
    const c = await metaWorld({ links: ['https://shop.test/products/a', 'https://shop.test/products/a'] });
    const r = await reviewMeta(c);
    assert.equal(r.status, 200);
    assert.deepEqual(visits, ['https://shop.test/products/a']);
    assert.ok(landing(r).some((i) => i.level === 'pass' && /opens/.test(i.title)), JSON.stringify(landing(r)));
    assert.ok(landing(r).some((i) => i.level === 'info' && /not read/.test(i.title)));
    assert.equal(warns(r).length, 0);
  });
  test('a missing page is a warning that names the ad, and the draft is still approvable (no blocker)', async () => {
    const c = await metaWorld({ links: ['https://shop.test/products/gone', 'https://shop.test/products/ok'] });
    table['https://shop.test/products/gone'] = 404;
    const r = await reviewMeta(c);
    const w = warns(r);
    assert.equal(w.length, 1, JSON.stringify(landing(r)));
    assert.match(w[0].title, /A link leads to a page that does not exist/);
    assert.match(w[0].detail, /reject ads whose page does not load/);
    assert.equal(r.json.data.scorecard.counts.block, 0);
    assert.ok(!landing(r).some((i) => i.level === 'pass' && /opens/.test(i.title)), 'no "all pages open" when one does not');
  });
  test('no website name, a server error, a slow page, and a redirect each get their own wording', async () => {
    const c = await metaWorld({ links: ['https://nowhere.test/a', 'https://shop.test/b', 'https://shop.test/c', 'https://shop.test/old'] });
    table['https://nowhere.test/a'] = { error: 'dns' }; table['https://shop.test/b'] = 502; table['https://shop.test/c'] = { error: 'timeout' }; table['https://shop.test/old'] = { status: 200, finalUrl: 'https://shop.test/' };
    const t = warns(await reviewMeta(c)).map((i) => i.title).join('\n');
    assert.match(t, /website address that does not exist/); assert.match(t, /website is returning an error/); assert.match(t, /did not answer in time/); assert.match(t, /sends people somewhere else/);
    assert.match(t, /shop\.test\/old → shop\.test/);
  });
  test('a site that turns our visit away is only an info line, never a warning', async () => {
    const c = await metaWorld({ links: ['https://shop.test/walled'] });
    table['https://shop.test/walled'] = 403;
    const r = await reviewMeta(c);
    assert.equal(warns(r).length, 0);
    const i = landing(r).find((x) => /could not be checked/.test(x.title));
    assert.ok(i && i.level === 'info'); assert.match(i.detail, /does not mean the page is broken/);
  });
  test('an ad with no link of its own is checked against the business website', async () => {
    const c = await metaWorld({ links: [null] });
    table['https://shop.test'] = 404;
    const r = await reviewMeta(c);
    assert.deepEqual(visits, ['https://shop.test']);
    assert.equal(warns(r).length, 1);
  });
  test('a failing check never fails the review itself', async () => {
    const c = await metaWorld({ links: ['https://shop.test/a'] });
    pc.useProbe(async () => { throw new Error('network down'); });
    const r = await reviewMeta(c);
    assert.equal(r.status, 200); assert.equal(warns(r).length, 0);
  });
  test('with the check switched off (as in tests) the old line stays and nothing is opened', async () => {
    const c = await metaWorld({ links: ['https://shop.test/a'] });
    pc.useProbe(null);
    const r = await reviewMeta(c);
    assert.ok(landing(r).some((i) => /not opened or read here/.test(i.title)));
    assert.equal(visits.length, 0);
  });
});

describe('Google: ad links and sitelink pages are opened', () => {
  const SL = [
    { linkText: 'Backpacks', description1: null, description2: null, finalUrl: 'https://shop.test/collections/backpacks', kind: 'collection' },
    { linkText: 'About Us', description1: null, description2: null, finalUrl: 'https://shop.test/pages/about-us', kind: 'about' },
  ];
  const world = async ({ channel = 'SEARCH', sitelinks = SL } = {}) => {
    const ws = await h.makeWorkspace();
    const acct = await h.row('google_ad_accounts', { organization_id: ws.org, connected_by_user_id: ws.owner.id, status: 'connected', google_customer_id: '1234567890', refresh_token: encrypt('rt'), currency_code: 'INR' });
    const draft = await h.row('google_campaign_drafts', { organization_id: ws.org, ad_account_id: acct, created_by_user_id: ws.owner.id, name: `S ${h.unique()}`, advertising_channel_type: channel, daily_budget: 500, currency: 'INR', status: 'draft', end_date: new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10), contains_eu_political_advertising: false, assets: JSON.stringify({ sitelinks }) });
    const group = await h.row('google_campaign_draft_ad_groups', { campaign_draft_id: draft, name: 'Bags', keywords: JSON.stringify([{ text: 'rain backpack', matchType: 'PHRASE' }]) });
    await h.row('google_campaign_draft_ads', { campaign_draft_ad_group_id: group, final_url: 'https://shop.test/', headlines: JSON.stringify(['One', 'Two', 'Three']), descriptions: JSON.stringify(['Desc one here', 'Desc two here']) });
    return { ws, draft };
  };
  const review = (c) => srv.call('GET', `/organizations/${c.ws.org}/google-campaign-drafts/${c.draft}/review`, { token: c.ws.owner.token });

  test('the ad page and every sitelink page are opened once each, and all passing says so', async () => {
    const c = await world();
    const r = await review(c);
    assert.equal(r.status, 200);
    assert.deepEqual(visits.sort(), ['https://shop.test/', 'https://shop.test/collections/backpacks', 'https://shop.test/pages/about-us']);
    assert.ok(landing(r).some((i) => i.level === 'pass' && /All 3 pages/.test(i.title)), JSON.stringify(landing(r)));
    assert.ok(!landing(r).some((i) => /sitelink pages are not opened/.test(i.title)), 'the sitelink "not opened" line goes once they are');
  });
  test('a sitelink to a missing page is named by its words', async () => {
    const c = await world();
    table['https://shop.test/pages/about-us'] = 404;
    const w = warns(await review(c));
    assert.equal(w.length, 1);
    assert.match(w[0].title, /"About Us"/);
  });
  test('a Performance Max draft opens only its asset group pages (it has no sitelinks)', async () => {
    const c = await world({ channel: 'PERFORMANCE_MAX' });
    await q("UPDATE google_campaign_drafts SET assets = ? WHERE id = ?", [JSON.stringify({ sitelinks: SL }), c.draft]);
    await review(c);
    assert.ok(!visits.some((u) => /collections|about-us/.test(u)), visits.join());
  });
  test('with the check off the sitelink line stays', async () => {
    const c = await world();
    pc.useProbe(null);
    const r = await review(c);
    assert.ok(landing(r).some((i) => /sitelink pages are not opened/.test(i.title)));
  });
});
