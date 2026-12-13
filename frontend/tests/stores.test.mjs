import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const u = await import('../src/utils/stores.js');
const hub = await import('../src/utils/settingsHub.js');
const views = await import('../src/utils/settingsViews.js');
const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');

describe('the store address as it is typed', () => {
  test('a short name, the Shopify address, a link and an admin link all become the Shopify address', () => {
    for (const [i, o] of Object.entries({ mystore: 'mystore.myshopify.com', ' MyStore.myshopify.com ': 'mystore.myshopify.com', 'https://my-store.myshopify.com/admin/orders': 'my-store.myshopify.com', 'https://admin.shopify.com/store/cool-shop/orders': 'cool-shop.myshopify.com' })) assert.deepEqual(u.checkShop(i), { ok: true, shop: o }, i);
  });
  test('blank and the shop\'s own web address are refused in words', () => {
    assert.match(u.checkShop('').message, /Enter your store address/);
    for (const bad of ['www.mybrand.com', 'mystore.myshopify.com.evil.com', 'my store', 'https://evil.com/?x=.myshopify.com']) { const r = u.checkShop(bad); assert.equal(r.ok, false, bad); assert.match(r.message, /mystore\.myshopify\.com/); }
  });
});

describe('what the owner is told', () => {
  test('each order status has a plain label', () => {
    assert.equal(u.orderStatus('sent').label, 'Sent to Meta'); assert.equal(u.orderStatus('failed').label, 'Needs attention'); assert.equal(u.orderStatus('waiting').tone, 'warn');
    assert.equal(u.orderStatus('sent', 'Google').label, 'Sent to Google'); assert.equal(u.orderStatus('failed', 'Google').label, 'Needs attention'); assert.equal(u.orderStatus('nonsense').label, 'Unknown'); assert.equal(u.orderStatus(undefined).tone, 'muted');
  });
  test('what is missing before Meta can receive sales', () => {
    assert.deepEqual(u.metaSteps({ hasAdAccount: true, hasPixel: true }), []);
    assert.equal(u.metaSteps({ hasAdAccount: false, hasPixel: false })[0].key, 'ad-account');
    assert.equal(u.metaSteps({ hasAdAccount: true, hasPixel: false })[0].key, 'pixel');
    assert.equal(u.metaSteps(undefined)[0].key, 'ad-account');
    assert.ok(u.metaSteps(undefined)[0].href.startsWith('/ads/'));
  });
  test('where one store reports on Meta: never guessed, and the account must still be connected', () => {
    const accts = [{ id: 3, name: 'Brand A' }, { id: 4, name: 'Brand B' }];
    const ready = u.metaStoreStatus({ meta: { adAccountId: 4, pixelId: '9', pixelName: 'Shop pixel', ready: true } }, accts);
    assert.equal(ready.key, 'ready'); assert.match(ready.text, /Shop pixel/); assert.match(ready.text, /Brand B/);
    assert.equal(u.metaStoreStatus({ meta: { adAccountId: 4, pixelId: '9', ready: true } }, accts).text.includes('9'), true, 'falls back to the Pixel id when it has no name');
    assert.equal(u.metaStoreStatus({ meta: { adAccountId: 9, pixelId: '9', ready: false } }, accts).key, 'account-gone');
    const choose = u.metaStoreStatus({ meta: { adAccountId: null, pixelId: null, ready: false } }, accts);
    assert.equal(choose.key, 'choose'); assert.match(choose.text, /Not set up/); assert.match(choose.text, /wait/);
    assert.equal(u.metaStoreStatus({}, []).key, 'no-account'); assert.equal(u.metaStoreStatus(undefined, undefined).key, 'no-account');
  });
  test('privacy requests: a shopper\'s data request asks the owner to act; erasures are just reported done', () => {
    const now = Date.parse('2026-12-13T00:00:00Z');
    const open = u.privacyRequestLine({ kind: 'data_request', status: 'open', hasData: true, dueAt: '2027-01-02T00:00:00Z', receivedAt: '2026-12-03T00:00:00Z' }, now);
    assert.equal(open.canDownload, true); assert.equal(open.tone, 'warn'); assert.match(open.detail, /within 20 days/); assert.match(open.title, /asked for their data/);
    assert.equal(u.privacyRequestLine({ kind: 'data_request', status: 'open', hasData: false }, now).canDownload, false);
    const done = u.privacyRequestLine({ kind: 'data_request', status: 'done', hasData: true }, now); assert.equal(done.tone, 'good'); assert.equal(done.canDownload, true);
    assert.equal(u.privacyRequestLine({ kind: 'data_request', status: 'done', hasData: false }, now).canDownload, false);
    const er = u.privacyRequestLine({ kind: 'customer_redact', status: 'done', summary: 'Erased the personal details of 2 orders.' }, now);
    assert.match(er.detail, /^Done\. Erased/); assert.equal(er.canDownload, false); assert.match(u.privacyRequestLine({ kind: 'shop_redact', status: 'done' }, now).title, /all its data/);
    assert.equal(u.privacyRequestLine(undefined).title, 'A privacy request');
  });
  test('the counts line and the last-order line', () => {
    assert.equal(u.countsLine({ sent: 4, pending: 1, waiting: 1, failed: 2, skipped: 3 }), '4 sent to Meta · 2 on the way · 2 need attention · 3 not sent');
    assert.equal(u.countsLine({}), 'No orders yet'); assert.equal(u.countsLine(null), 'No orders yet');
    const now = Date.parse('2026-12-12T12:00:00Z');
    assert.equal(u.lastOrderText(null), 'No orders received yet'); assert.equal(u.lastOrderText('2026-12-12T11:59:30Z', now), 'Last order just now');
    assert.equal(u.lastOrderText('2026-12-12T11:30:00Z', now), 'Last order 30 minutes ago'); assert.equal(u.lastOrderText('2026-12-12T10:00:00Z', now), 'Last order 2 hours ago'); assert.equal(u.lastOrderText('2026-12-08T12:00:00Z', now), 'Last order 4 days ago');
  });
  test('money survives a currency code it does not know', () => { assert.match(u.money(1499, 'INR'), /1,499/); assert.equal(u.money(5, 'ZZZZ'), '5 ZZZZ'); });
  test('the duplicate warning names the thing to turn off', () => {
    assert.match(u.DUPLICATE_WARNING, /turn that sharing off in Shopify/); assert.match(u.DUPLICATE_WARNING, /order number/);
  });
  test('the notice never calls the data anonymous or says Meta only gets the scrambled version, and covers both platforms', () => {
    const all = [u.PRIVACY_LINE, u.RETENTION_LINE, u.PURPOSE_LINE, u.RESPONSIBILITY_LINE, ...u.SENT_TO.meta.items, ...u.SENT_TO.google.items].join(' ');
    assert.doesNotMatch(all, /only receives the scrambled/i); assert.doesNotMatch(u.PRIVACY_LINE, /no readable name/);
    assert.match(u.PRIVACY_LINE, /not anonymous/);
    const meta = u.SENT_TO.meta.items.join(' | '); const google = u.SENT_TO.google.items.join(' | ');
    for (const w of [/email, phone, name, city, state, postcode, country/, /IP address/, /user agent/, /fbc/, /order total and currency/, /product's id, quantity and price/, /page address/]) assert.match(meta, w);
    for (const w of [/gclid, gbraid or wbraid/, /order total and currency/, /hashed/, /Only orders that came from a Google ad click/]) assert.match(google, w);
    assert.match(u.RETENTION_LINE, /30 days/); assert.match(u.RETENTION_LINE, /switch sending off/); assert.match(u.RETENTION_LINE, /cannot be recalled/);
    assert.match(u.PURPOSE_LINE, /only to report purchases/); assert.match(u.RESPONSIBILITY_LINE, /lawful basis/); assert.match(u.RESPONSIBILITY_LINE, /privacy professional/);
  });
  test('the connected banner says nothing is reported until each platform is turned on', () => { assert.match(u.CONNECTED_BANNER, /Nothing is reported to Meta or Google yet/); });
  test('the consent date line', () => {
    assert.equal(u.consentLine(null, 'meta'), null); assert.equal(u.consentLine({ meta: null }, 'meta'), null);
    assert.match(u.consentLine({ meta: { at: '2026-12-13T10:00:00Z' } }, 'meta'), /^Turned on 13 Dec 2026$/);
    assert.equal(u.consentTitle('google'), 'What Google Ads receives for each order');
  });
});

describe('Google reporting', () => {
  test('what is missing before sales can reach Google', () => {
    assert.equal(u.googleSteps([], { google: { ready: false } })[0].key, 'google-account'); assert.equal(u.googleSteps(undefined, null)[0].key, 'google-account'); assert.ok(u.googleSteps([], {})[0].href.includes('platform=google'));
    assert.deepEqual(u.googleSteps([{ id: 1 }], { google: { ready: false } }).map((x) => [x.key, x.action]), [['google-setup', 'setup']]);
    assert.deepEqual(u.googleSteps([{ id: 1 }], { google: { ready: true } }), []);
  });
  test('the counts line can name Google; the destinations line says where sales go', () => {
    assert.equal(u.countsLine({ sent: 2, skipped: 3 }, 'Google'), '2 sent to Google · 3 not sent'); assert.equal(u.countsLine({ sent: 2 }), '2 sent to Meta');
    assert.equal(u.destinationsLine({ sendToMeta: true, sendToGoogle: true, google: { ready: true } }), 'Sending purchases to Meta and Google');
    assert.equal(u.destinationsLine({ sendToMeta: true, sendToGoogle: true, google: { ready: false } }), 'Sending purchases to Meta');
    assert.equal(u.destinationsLine({ sendToMeta: false, sendToGoogle: true, google: { ready: true } }), 'Sending purchases to Google');
    assert.equal(u.destinationsLine({ sendToMeta: false, sendToGoogle: false }), 'Purchases are not being sent');
  });
  test('the notices say what Google can and cannot credit, and warn about double counting', () => {
    assert.match(u.GOOGLE_EXPLAINER, /Google ad click/); assert.match(u.GOOGLE_SECONDARY_NOTE, /secondary/); assert.match(u.GOOGLE_PRIMARY_WARNING, /twice/);
  });
});

describe('Connected accounts overview', () => {
  const base = { meta: [], google: [], social: [] };
  test('without the stores input the overview is unchanged', () => { assert.ok(!hub.accountsOverview(base).some((r) => r.group === 'store')); });
  test('no store offers Connect; a connected one shows what it does; a disconnected one offers Reconnect; loading is not a failure', () => {
    const none = hub.accountsOverview({ ...base, stores: [] }).find((r) => r.group === 'store');
    assert.equal(none.state, 'none'); assert.equal(none.action, 'Connect'); assert.equal(none.href, '/settings/accounts?view=stores');
    const rows = hub.accountsOverview({ ...base, stores: [{ id: 1, shopDomain: 'a.myshopify.com', status: 'connected', sendToMeta: true }, { id: 2, shopDomain: 'b.myshopify.com', status: 'revoked', sendToMeta: true }, { id: 3, shopDomain: 'c.myshopify.com', status: 'connected', sendToMeta: false }] }).filter((r) => r.group === 'store');
    assert.deepEqual(rows.map((r) => r.state), ['connected', 'reconnect', 'connected']); assert.equal(rows[0].detail, 'Sending purchases to Meta'); assert.match(rows[2].detail, /not being sent/);
    const both = hub.accountsOverview({ ...base, stores: [{ id: 4, shopDomain: 'd.myshopify.com', status: 'connected', sendToMeta: true, sendToGoogle: true, google: { ready: true } }] }).find((r) => r.group === 'store');
    assert.equal(both.detail, 'Sending purchases to Meta and Google'); assert.equal(rows[1].action, 'Reconnect');
    assert.equal(hub.needsReconnect(hub.accountsOverview({ ...base, stores: [{ id: 2, status: 'revoked' }] })), 1);
    assert.equal(hub.accountsOverview({ ...base, stores: null }).find((r) => r.group === 'store').state, 'unknown');
  });
  test('"Online store" is a view of Connected accounts', () => { assert.ok(views.ACCOUNT_VIEWS.some((v) => v.key === 'stores' && v.label === 'Online store')); assert.equal(views.settingsView(views.ACCOUNT_VIEWS, 'stores').key, 'stores'); });
});

describe('the screen is wired to everything the server offers', () => {
  const api = read('../src/store/api/storesApi.js'); const panel = read('../src/components/settings/panels/StoresPanel.js'); const page = read('../src/pages/settings/accounts.js');
  test('every change refreshes the list', () => {
    assert.match(api, /setStoreSending[\s\S]*?invalidatesTags: \['Stores'\]/); assert.match(api, /disconnectStore[\s\S]*?invalidatesTags: \['Stores'\]/); assert.match(api, /setStoreGoogleSending[\s\S]*?invalidatesTags: \['Stores'\]/); assert.match(api, /setupStoreGoogle[\s\S]*?invalidatesTags: \['Stores'\]/);
    assert.match(read('../src/store/api/baseApi.js'), /'Stores'/);
  });
  test('the panel uses all four endpoints, hides changes from viewers, and shows both notices', () => {
    for (const h of ['useGetStoresQuery', 'useGetStoreConnectUrlMutation', 'useSetStoreSendingMutation', 'useSetStoreGoogleSendingMutation', 'useSetupStoreGoogleMutation', 'useDisconnectStoreMutation']) assert.ok(panel.includes(h), h);
    assert.match(panel, /role !== 'viewer'/); assert.match(panel, /role === 'owner'/); assert.match(panel, /GOOGLE_PRIMARY_WARNING/); assert.match(panel, /data-consent-confirm/); assert.match(panel, /confirmed: true/); assert.match(panel, /canEdit && provider/); assert.match(panel, /DUPLICATE_WARNING/); assert.match(panel, /PRIVACY_LINE/);
    assert.ok(!/AppLayout|<PageHeader|min-h-screen/.test(panel), 'a panel carries only the body');
  });
  test('the page opens the panel for ?view=stores and the overview lists stores', () => { assert.match(page, /stores: <StoresPanel \/>/); assert.match(page, /useGetStoresQuery/); });
  test('the page the store sends people back to is this view', () => { assert.match(read('../../backend/src/controllers/storeConnection.controller.js'), /\/settings\/accounts\?view=stores/); });
});

describe('what the store screen promises, and why an order was not sent', () => {
  test('the intro states what each platform needs and no longer says every sale is reported', () => {
    assert.doesNotMatch(u.STORES_INTRO, /every (real )?sale/i); assert.match(u.STORES_INTRO, /Nothing is sent until you switch it on for each platform/);
    assert.match(u.STORES_INTRO, /Meta needs a Pixel/); assert.match(u.STORES_INTRO, /Google can only credit a sale that came from a Google ad click/); assert.match(u.STORES_INTRO, /other sales are not sent to Google/);
    assert.doesNotMatch(u.CONNECTED_BANNER, /will now be reported/); assert.match(u.CONNECTED_BANNER, /choose a Pixel/); assert.match(u.CONNECTED_BANNER, /Google ad click/);
    assert.match(u.GOOGLE_EXPLAINER, /click id/); assert.match(u.GOOGLE_EXPLAINER, /conversion action/);
  });
  test('the reasons are one line each, with the count, the platform and the stored reason', () => {
    const lines = u.reasonLines([{ target: 'google', status: 'skipped', count: 12, note: 'No Google ad click came with this order.' }, { target: 'meta', status: 'waiting', count: 1, note: 'Waiting for a Pixel.' }, { target: 'meta', status: 'failed', count: 2, note: '' }]);
    assert.deepEqual(lines.map((l) => l.text), ['12 orders not sent for Google: No Google ad click came with this order.', '1 order waiting for Meta: Waiting for a Pixel.']);
    assert.deepEqual(u.reasonLines(undefined), []); assert.deepEqual(u.reasonLines(null), []);
  });
  test('the screen shows the reasons and no longer hides the Google reason on a not-sent order', () => {
    const panel = read('../src/components/settings/panels/StoresPanel.js');
    assert.match(panel, /data-reasons/); assert.match(panel, /reasonLines\(c\.reasons\)/); assert.doesNotMatch(panel, /googleStatus !== 'skipped'/);
    assert.match(read('../src/utils/settingsViews.js'), /sales can be reported to Meta and Google/);
  });
});
