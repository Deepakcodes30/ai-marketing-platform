const dns = require('dns').promises;
const { URL } = require('url');

const net = require('net');

// Parses an IPv4 string into 4 octets, or null.
const v4Octets = (addr) => {
  if (net.isIPv4(addr)) return addr.split('.').map(Number);
  return null;
};

const isPrivateV4 = ([a, b]) =>
  a === 0 || a === 10 || a === 127 ||
  (a === 100 && b >= 64 && b <= 127) || // carrier-grade NAT
  (a === 169 && b === 254) ||
  (a === 172 && b >= 16 && b <= 31) ||
  (a === 192 && b === 168) ||
  (a === 192 && b === 0) ||
  (a === 198 && (b === 18 || b === 19)) ||
  a >= 224; // multicast + reserved + broadcast

// Expands any IPv6 text form to 8 16-bit groups, or null.
const v6Groups = (addr) => {
  if (!net.isIPv6(addr)) return null;
  let a = addr.split('%')[0].toLowerCase();
  // embedded dotted IPv4 tail
  const tail = a.match(/(\d+\.\d+\.\d+\.\d+)$/);
  if (tail) {
    const o = tail[1].split('.').map(Number);
    a = a.slice(0, -tail[1].length) + ((o[0] << 8) | o[1]).toString(16) + ':' + ((o[2] << 8) | o[3]).toString(16);
  }
  const [head, rest] = a.split('::');
  const h = head ? head.split(':') : [];
  const r = rest !== undefined ? (rest ? rest.split(':') : []) : [];
  const fill = rest !== undefined ? new Array(8 - h.length - r.length).fill('0') : [];
  return [...h, ...fill, ...r].map((g) => parseInt(g || '0', 16));
};

const isPrivateAddress = (address) => {
  const o = v4Octets(address);
  if (o) return isPrivateV4(o);
  const g = v6Groups(address);
  if (!g) return true; // unparseable: refuse
  const allZeroTo = (n) => g.slice(0, n).every((x) => x === 0);
  if (allZeroTo(7) && (g[7] === 0 || g[7] === 1)) return true; // :: and ::1
  // IPv4-mapped (::ffff:a.b.c.d) and IPv4-compatible (::a.b.c.d): judge the IPv4 part
  if ((allZeroTo(5) && g[5] === 0xffff) || allZeroTo(6)) {
    return isPrivateV4([g[6] >> 8, g[6] & 255]);
  }
  if (g[0] === 0x64 && g[1] === 0xff9b) return isPrivateV4([g[6] >> 8, g[6] & 255]); // NAT64
  if ((g[0] & 0xfe00) === 0xfc00) return true; // fc00::/7 unique-local
  if ((g[0] & 0xffc0) === 0xfe80) return true; // link-local
  if ((g[0] & 0xffc0) === 0xfec0) return true; // site-local (deprecated)
  if ((g[0] & 0xff00) === 0xff00) return true; // multicast
  if (g[0] === 0x2002) return isPrivateV4([g[1] >> 8, g[1] & 255]); // 6to4 embeds an IPv4
  return false;
};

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

  const literal = hostname.replace(/^\[|\]$/g, '');
  let addresses;
  try {
    addresses = net.isIP(literal) ? [{ address: literal }] : await dns.lookup(hostname, { all: true });
  } catch {
    throw new Error('Could not resolve this website — check the address and try again.');
  }

  const isPrivate = addresses.some(({ address }) => isPrivateAddress(address));
  if (isPrivate) {
    throw new Error('This website address is not allowed.');
  }

  return parsed;
};

// assertPublicHttpUrl checks the address, but the HTTP client then resolves
// the name AGAIN to connect - a hostile DNS server can answer "public" the
// first time and "127.0.0.1" the second (DNS rebinding). This is passed to
// the client as its `lookup`, so the very address the socket connects to is
// the one that was checked: it resolves, refuses if ANY answer is private,
// and hands back only that vetted answer.
const pinnedLookup = (hostname, options, callback) => {
  const cb = typeof options === 'function' ? options : callback;
  const opts = typeof options === 'function' ? {} : options || {};
  dns.lookup(hostname, { all: true, family: opts.family || 0 })
    .then((addresses) => {
      if (!addresses.length || addresses.some(({ address }) => isPrivateAddress(address))) {
        const err = new Error('This website address is not allowed.');
        err.code = 'ESSRFBLOCKED';
        return cb(err);
      }
      if (opts.all) return cb(null, addresses);
      return cb(null, addresses[0].address, addresses[0].family);
    })
    .catch((err) => cb(err));
};

module.exports = { assertPublicHttpUrl, isPrivateAddress, pinnedLookup };
