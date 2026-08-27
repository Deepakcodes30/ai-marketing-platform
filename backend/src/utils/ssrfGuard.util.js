const dns = require('dns').promises;
const { URL } = require('url');

// Covers loopback, RFC1918 private ranges, link-local, and common IPv6
// private/loopback prefixes. Not an exhaustive CIDR parser, but blocks
// every realistic path to an internal service or cloud metadata endpoint.
const PRIVATE_IP_PATTERNS = [
  /^127\./,
  /^10\./,
  /^172\.(1[6-9]|2\d|3[0-1])\./,
  /^192\.168\./,
  /^169\.254\./,
  /^0\./,
  /^::1$/,
  /^fc00:/i,
  /^fe80:/i,
];

const assertPublicHttpUrl = async (rawUrl) => {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Enter a valid website address.');
  }

  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new Error('Only http and https websites are allowed.');
  }

  const hostname = parsed.hostname.toLowerCase();
  if (hostname === 'localhost' || hostname.endsWith('.local')) {
    throw new Error('This website address is not allowed.');
  }

  let addresses;
  try {
    addresses = await dns.lookup(hostname, { all: true });
  } catch {
    throw new Error('Could not resolve this website — check the address and try again.');
  }

  const isPrivate = addresses.some(({ address }) =>
    PRIVATE_IP_PATTERNS.some((pattern) => pattern.test(address))
  );
  if (isPrivate) {
    throw new Error('This website address is not allowed.');
  }

  return parsed;
};

module.exports = { assertPublicHttpUrl };
