// The list of social platforms the app can act on (publish, count followers, read the inbox, read post results).
//
// To add a platform (TikTok, LinkedIn, YouTube ...): write a file here that exports an adapter and register it below. The rest of
// the app asks this registry and never names a platform. See ../README.md for the full checklist.
//
// An adapter is:
//   platform      the value stored in social_accounts.platform / social_posts.platform, lowercase ('tiktok')
//   label         the name people see ('TikTok')
//   capabilities  { publish, followers, inbox, importPosts, insights } - true only for what the adapter really implements
//   requiresMedia true when a post cannot be text-only (optional); requiresMediaMessage is the message shown (optional)
//   publish(post, account, accessToken, hooks)  -> the platform's post id            (required when capabilities.publish)
//                                                   Call `await hooks.beforeFinalStep({ containerId })` right before the one call that makes the post public, so a lost answer is
//                                                   not mistaken for "not posted" (the app then checks instead of posting twice).
//   findPublished(post, account, accessToken)    -> { state: 'published', platformPostId } | { state: 'not_published' } | { state: 'unknown' }
//                                                   Optional but advised: asked some minutes after an attempt whose answer was lost. Without it, a person settles such a post by hand.
//   fetchFollowers(account, accessToken)         -> a number                         (required when capabilities.followers)
//   syncInbox(account, accessToken, { upsertInboxItem }) -> array of new inbox rows  (required when capabilities.inbox and not Meta)
//
// A platform with no adapter, or a capability left false, is skipped quietly by the background jobs - it never crashes them.
const REQUIRED_CAPABILITY_FUNCTIONS = { publish: 'publish', followers: 'fetchFollowers' };

const adapters = new Map();

const register = (adapter) => {
  if (!adapter || typeof adapter.platform !== 'string' || !/^[a-z][a-z0-9_]{1,29}$/.test(adapter.platform)) {
    throw new Error('A platform adapter needs a lowercase "platform" id (letters, digits, underscore; at most 30 characters).');
  }
  if (!adapter.label || typeof adapter.label !== 'string') throw new Error(`Platform adapter "${adapter.platform}" needs a "label".`);
  if (!adapter.capabilities || typeof adapter.capabilities !== 'object') throw new Error(`Platform adapter "${adapter.platform}" needs "capabilities".`);
  for (const [capability, fn] of Object.entries(REQUIRED_CAPABILITY_FUNCTIONS)) {
    if (adapter.capabilities[capability] && typeof adapter[fn] !== 'function') {
      throw new Error(`Platform adapter "${adapter.platform}" says it supports "${capability}" but has no ${fn}() function.`);
    }
  }
  if (adapters.has(adapter.platform)) throw new Error(`Platform adapter "${adapter.platform}" is already registered.`);
  adapters.set(adapter.platform, adapter);
  return adapter;
};

// Removes one (used by tests that register a stand-in platform; the app itself never unregisters).
const unregister = (key) => adapters.delete(key);

const get = (platform) => adapters.get(platform) || null;
const list = () => [...adapters.values()];
const supports = (platform, capability) => !!(get(platform) && get(platform).capabilities[capability]);

register(require('./facebook'));
register(require('./instagram'));

module.exports = { register, unregister, get, list, supports };
