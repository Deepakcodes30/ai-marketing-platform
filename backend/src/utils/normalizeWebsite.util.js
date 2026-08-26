// Accepts input with or without a protocol and always stores a full,
// usable URL — so "novabackpacks.com" and "https://novabackpacks.com"
// end up identical in the database.
const normalizeWebsite = (url) => {
  if (!url) return url;
  return /^https?:\/\//i.test(url) ? url : `https://${url}`;
};

module.exports = normalizeWebsite;
