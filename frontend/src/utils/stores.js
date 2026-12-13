// What the Online store screen says, as plain functions of the data the server sends. Nothing here talks to the network.

// What a stored order's Meta status means to the owner, in their words.
export const ORDER_STATUS = {
  sent: { label: 'Sent to Meta', tone: 'good' },
  pending: { label: 'Sending soon', tone: 'info' },
  waiting: { label: 'Waiting', tone: 'warn' },
  failed: { label: 'Needs attention', tone: 'bad' },
  skipped: { label: 'Not sent', tone: 'muted' },
};
export const orderStatus = (s, where = 'Meta') => { const o = ORDER_STATUS[s] || { label: 'Unknown', tone: 'muted' }; return s === 'sent' ? { ...o, label: `Sent to ${where}` } : o; };

// "mystore", "mystore.myshopify.com", a pasted https link or an admin link -> the shop address we will use, or the plain-words reason it cannot be one.
// (The server checks it again; this only saves a round trip for an obvious typo.)
export const checkShop = (input) => {
  let s = String(input || '').trim().toLowerCase().replace(/^https?:\/\//, '');
  if (!s) return { ok: false, message: 'Enter your store address.' };
  const admin = s.match(/^admin\.shopify\.com\/store\/([a-z0-9][a-z0-9-]*)/);
  if (admin) s = admin[1];
  s = s.split(/[/?#]/)[0];
  if (s && !s.includes('.')) s = `${s}.myshopify.com`;
  if (!/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(s)) return { ok: false, message: 'Use your store\'s Shopify address, like mystore.myshopify.com (not your own web address).' };
  return { ok: true, shop: s };
};

// What still has to happen before purchases can reach Meta. Empty = ready.
export const metaSteps = (meta) => {
  const m = meta || {};
  if (!m.hasAdAccount) return [{ key: 'ad-account', text: 'Connect your Meta ad account', href: '/ads/campaigns?view=manage&platform=meta' }];
  if (!m.hasPixel) return [{ key: 'pixel', text: 'Choose the Pixel for your Meta ad account', href: '/ads/campaigns?view=manage&platform=meta' }];
  return [];
};

// Where one store's purchases go on Meta. The owner picks an ad account and one of its Pixels for each store; nothing is guessed, so a store with no choice is "not set up".
// -> { key: 'ready' | 'no-account' | 'choose' | 'account-gone', text }
export const metaStoreStatus = (connection, accounts) => {
  const m = (connection && connection.meta) || {};
  const list = Array.isArray(accounts) ? accounts : [];
  if (m.ready) {
    const acct = list.find((a) => a.id === m.adAccountId);
    return { key: 'ready', text: `Reporting into Pixel “${m.pixelName || m.pixelId}”${acct ? ` on ${acct.name}` : ''}.` };
  }
  if (m.pixelId && m.adAccountId) return { key: 'account-gone', text: 'The Meta ad account chosen for this store is no longer connected. Reconnect it, or choose another.' };
  if (!list.length) return { key: 'no-account', text: 'Connect your Meta ad account first.' };
  return { key: 'choose', text: 'Not set up: choose which Meta ad account and Pixel receive this store\'s purchases. Until then its orders wait.' };
};

// One short line per store: how its orders are doing.
export const countsLine = (counts, where = 'Meta') => {
  const c = counts || {};
  const parts = [];
  if (c.sent) parts.push(`${c.sent} sent to ${where}`);
  const waiting = (c.pending || 0) + (c.waiting || 0);
  if (waiting) parts.push(`${waiting} on the way`);
  if (c.failed) parts.push(`${c.failed} need attention`);
  if (c.skipped) parts.push(`${c.skipped} not sent`);
  return parts.length ? parts.join(' · ') : 'No orders yet';
};

export const money = (amount, currency) => {
  try { return new Intl.NumberFormat('en', { style: 'currency', currency, maximumFractionDigits: 2 }).format(amount); } catch { return `${amount} ${currency || ''}`.trim(); }
};

export const lastOrderText = (iso, now = Date.now()) => {
  if (!iso) return 'No orders received yet';
  const mins = Math.max(0, Math.round((now - new Date(iso).getTime()) / 60000));
  if (mins < 2) return 'Last order just now';
  if (mins < 60) return `Last order ${mins} minutes ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 48) return `Last order ${hrs} hour${hrs === 1 ? '' : 's'} ago`;
  return `Last order ${Math.round(hrs / 24)} days ago`;
};

export const DUPLICATE_WARNING = 'If your Shopify store already sends purchases to Meta itself (through the Facebook & Instagram sales channel\'s data sharing, also called the Conversions API), turn that sharing off in Shopify. Otherwise Meta may count some sales twice. We label every sale with its order number, which lets Meta recognise the same sale, but running only one sender is the safest.';
// What each ad platform receives for a reported order, in plain words. Hashing (scrambling) is not the same as anonymous: the platform can match a hash to its own users, so this is still personal data.
export const SENT_TO = {
  meta: {
    name: 'Meta',
    items: [
      'The shopper\'s email, phone, name, city, state, postcode, country and your store\'s customer id, each scrambled (hashed)',
      'The shopper\'s IP address and browser details (user agent), as they are',
      'Meta\'s ad-click id (fbc), when the shopper came from a Meta ad',
      'The order total and currency, and each product\'s id, quantity and price',
      'The order number (to avoid counting it twice), the time of the order and the page address it was made on',
    ],
  },
  google: {
    name: 'Google Ads',
    items: [
      'Google\'s ad-click id (gclid, gbraid or wbraid). Only orders that came from a Google ad click are sent',
      'The order total and currency, the order number and the time of the order',
      'The shopper\'s email and phone, scrambled (hashed), only when the order has a Google click id',
    ],
  },
};
export const RETENTION_LINE = 'The shopper\'s personal details are erased from here 30 days after the order is reported, straight away if you switch sending off, and when a shopper asks Shopify to erase their data. The order number, total and date stay so your order list still adds up. Data already sent to Meta or Google is held by them under their own policies and cannot be recalled from here.';
export const PURPOSE_LINE = 'Used only to report purchases back to the ad platform so it can measure and improve your ads. Not used for anything else.';
export const RESPONSIBILITY_LINE = 'You decide whether to share this. Shoppers\' details are only yours to share if you have a lawful basis for it and, where the law or Shopify\'s terms require it, their consent (for example through a cookie or privacy banner on your store and a privacy policy that names Meta and Google). If you are not sure, ask a privacy professional before you turn this on.';
export const CONSENT_CHECK = 'I have read this, and I am allowed to share this shopper information with this platform.';
export const consentTitle = (platform) => `What ${SENT_TO[platform] ? SENT_TO[platform].name : 'the platform'} receives for each order`;
export const consentLine = (consent, platform) => {
  const c = consent && consent[platform];
  if (!c || !c.at) return null;
  const d = new Date(c.at);
  return `Turned on ${Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}`.trim();
};
// Kept so older callers keep working: a single honest sentence, never "anonymous".
export const PRIVACY_LINE = 'Shopper details are scrambled (hashed) before they are stored, but scrambled is not anonymous. Nothing is sent to Meta or Google until you turn it on for that platform and confirm what is shared.';

// Google: what is missing before sales can reach it. { key, text, href? , action? } - an item with `action: 'setup'` is done with a button, not a link.
export const googleSteps = (accounts, connection) => {
  if (!Array.isArray(accounts) || accounts.length === 0) return [{ key: 'google-account', text: 'Connect your Google Ads account', href: '/ads/campaigns?view=manage&platform=google' }];
  if (!connection || !connection.google || !connection.google.ready) return [{ key: 'google-setup', text: 'Set up Google reporting for this store', action: 'setup' }];
  return [];
};

// The line under a store that says where its sales are going.
export const destinationsLine = (c) => {
  const meta = c.sendToMeta;
  const google = c.sendToGoogle && c.google && c.google.ready;
  if (meta && google) return 'Sending purchases to Meta and Google';
  if (meta) return 'Sending purchases to Meta';
  if (google) return 'Sending purchases to Google';
  return 'Purchases are not being sent';
};

// What the screen promises, and on what condition. Meta needs a chosen Pixel; Google can only credit a sale that came from a Google ad click (its click id), and needs a conversion
// action. A sale that does not meet this is not sent, and the store list says which and why.
export const STORES_INTRO = 'Connect your online store and its real sales can be reported to Meta and Google Ads, even when a browser blocks tracking, so the ad platforms learn which ads bring paying customers. Meta needs a Pixel chosen below. Google can only credit a sale that came from a Google ad click, and needs reporting set up below; other sales are not sent to Google. Nothing is sent until you switch it on for each platform and confirm what is shared.';
export const CONNECTED_BANNER = 'Store connected. Nothing is reported to Meta or Google yet: choose a Pixel and set up Google below, then switch on each platform and confirm what is shared. Only orders that came from a Google ad click can be sent to Google.';

// "Why were some orders not sent?" - the reasons stored on the orders, as one line each. `reasons` is what the server sends for a store.
const STATUS_WORDS = { waiting: 'waiting', failed: 'failed', skipped: 'not sent' };
export const reasonLines = (reasons) => (Array.isArray(reasons) ? reasons : []).filter((r) => r && r.note).map((r, i) => ({
  key: `${r.target}-${r.status}-${i}`,
  target: r.target === 'google' ? 'Google' : 'Meta',
  status: STATUS_WORDS[r.status] || r.status,
  count: r.count,
  note: r.note,
  text: `${r.count} order${r.count === 1 ? '' : 's'} ${STATUS_WORDS[r.status] || r.status} for ${r.target === 'google' ? 'Google' : 'Meta'}: ${r.note}`,
}));

export const GOOGLE_EXPLAINER = 'Google can only credit a sale to an ad when the order came from a Google ad click (the store has to capture its click id), and when a conversion action is set up here. Orders without a click are shown as "Not sent", with the reason. Customer details are scrambled the same way before they go to Google.';
export const GOOGLE_SECONDARY_NOTE = 'Sales are reported to Google as a separate "secondary" conversion, so they do not change how your existing campaigns bid or double-count with your Google tag. Campaigns made here can use it as their goal.';
export const GOOGLE_PRIMARY_WARNING = 'Only turn this on if your website does not already report purchases to Google with its own tag. Otherwise Google counts each sale twice.';

// One line per privacy request a store platform passed on: what it was, whether the owner has something to do, and by when.
const KIND_TEXT = { data_request: 'A shopper asked for their data', customer_redact: 'A shopper asked for their data to be erased', shop_redact: 'A store asked for all its data to be erased' };
export const privacyRequestLine = (r, now = Date.now()) => {
  const r0 = r || {};
  const title = KIND_TEXT[r0.kind] || 'A privacy request';
  const received = r0.receivedAt ? new Date(r0.receivedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
  if (r0.kind === 'data_request' && r0.status !== 'done') {
    const days = r0.dueAt ? Math.max(0, Math.ceil((new Date(r0.dueAt).getTime() - now) / 86400000)) : null;
    return { title, received, tone: 'warn', detail: r0.hasData ? `Download what we hold and pass it to the shopper${days === null ? '' : ` within ${days} day${days === 1 ? '' : 's'}`}.` : 'The data is no longer available.', canDownload: Boolean(r0.hasData) };
  }
  if (r0.kind === 'data_request') return { title, received, tone: 'good', detail: r0.hasData ? 'Downloaded. You can download it again until it is removed after 30 days.' : 'Downloaded. The data has been removed from here.', canDownload: Boolean(r0.hasData) };
  return { title, received, tone: 'good', detail: `Done. ${r0.summary || ''}`.trim(), canDownload: false };
};

export const PRIVACY_INTRO = 'When a shopper (or a store) asks Shopify to see or erase their data, Shopify passes the request to us and it appears here. Erasing is done for you automatically. A request to see a shopper\'s data waits here for you to download and pass on.';
