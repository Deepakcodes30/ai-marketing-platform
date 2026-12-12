// The page an ad sends people to. One rule for every place a person can type one (Meta ads, Google Search ads, Performance Max asset groups), so a link that would
// make a broken or unsafe ad is refused with a message the person can act on, BEFORE anything is sent to Meta or Google.
//   - Typed without a protocol ("shop.example.com/p/1") -> https is added, like the business website field.
//   - Only http and https. No javascript:, data:, file: and the like.
//   - A real public-looking host: not localhost, not a bare IP address, no spaces, no embedded user:password.
//   - At most 2000 characters (the shorter of what Meta and Google accept).
// Returns the cleaned URL, or null when the input is blank (meaning "use the default"). Throws a plain Error with a person-readable message otherwise.
const MAX_LENGTH = 2000;

const cleanDestinationUrl = (input) => {
  if (input == null) return null;
  const raw = String(input).trim();
  if (!raw) return null;
  if (/\s/.test(raw)) throw new Error('That link has a space in it. Paste the full address of the page, for example https://yourshop.com/products/blue-bag.');
  if (raw.length > MAX_LENGTH) throw new Error(`That link is too long (the limit is ${MAX_LENGTH} characters). Use the page's shorter address.`);
  if (/^[a-z][a-z0-9+.-]*:/i.test(raw) && !/^https?:\/\//i.test(raw)) throw new Error('A destination link must start with http:// or https://.');
  const withProtocol = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  let u;
  try { u = new URL(withProtocol); } catch { throw new Error('That does not look like a web address. Paste the full address of the page, for example https://yourshop.com/products/blue-bag.'); }
  if (u.username || u.password) throw new Error('A destination link cannot contain a username or password.');
  const host = u.hostname.toLowerCase();
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) throw new Error('That address only works on your own computer, so people could not open it. Use your live website address.');
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(':')) throw new Error('Use your website\'s name (like yourshop.com), not a numeric address.');
  if (!host.includes('.')) throw new Error('That address has no website name in it (like yourshop.com).');
  return u.toString();
};

module.exports = { cleanDestinationUrl, MAX_DESTINATION_URL_LENGTH: MAX_LENGTH };
