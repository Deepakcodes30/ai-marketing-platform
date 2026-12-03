// The ways a person can connect social accounts ("connect providers"). One card on the Social Accounts screen per connector.
//
// A connector is:
//   id            lowercase, used in the connect URL and the callback URL ('meta', 'instagram', later 'tiktok')
//   label         the card title
//   description   one line under the title
//   requirements  one line of what the person needs first (shown on the card)
//   platforms     the platform ids it can add accounts for (['facebook','instagram'])
//   isConfigured()          true when the keys it needs are set; false hides/disables the card
//   authUrl(state)          the address to send the browser to (state is already signed)
//   exchange({ code })      trades the code for tokens and returns { accounts: [...], notices: [...] }
//   refresh(account, accessToken)  optional: -> { accessToken, tokenExpiresAt } for logins that must be renewed
//
// Each account that exchange() returns is plain data (nothing encrypted yet; the service encrypts and stores it):
//   { platform, platformAccountId, accountName, profilePictureUrl?, accessToken, refreshToken?, tokenExpiresAt?, connectionMethod, metadata? }
//
// Everything after that (saving, listing, pausing, disconnecting, publishing, the inbox) is generic. See ../README.md.
const connectors = new Map();

const register = (connector) => {
  if (!connector || typeof connector.id !== 'string' || !/^[a-z][a-z0-9_]{1,29}$/.test(connector.id)) {
    throw new Error('A connector needs a lowercase "id" (letters, digits, underscore; at most 30 characters).');
  }
  for (const key of ['label', 'description', 'requirements']) {
    if (typeof connector[key] !== 'string' || !connector[key]) throw new Error(`Connector "${connector.id}" needs a "${key}".`);
  }
  if (!Array.isArray(connector.platforms) || !connector.platforms.length) throw new Error(`Connector "${connector.id}" needs a "platforms" list.`);
  for (const fn of ['isConfigured', 'authUrl', 'exchange']) {
    if (typeof connector[fn] !== 'function') throw new Error(`Connector "${connector.id}" needs a ${fn}() function.`);
  }
  if (connectors.has(connector.id)) throw new Error(`Connector "${connector.id}" is already registered.`);
  connectors.set(connector.id, connector);
  return connector;
};

// Removes one (used by tests that register a stand-in platform; the app itself never unregisters).
const unregister = (key) => connectors.delete(key);

const get = (id) => connectors.get(id) || null;
const list = () => [...connectors.values()];

register(require('./meta.connector'));
register(require('./instagram.connector'));

module.exports = { register, unregister, get, list };
