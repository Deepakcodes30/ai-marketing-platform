const net = require('net');

// Expands any valid IPv6 string (including "::" shorthand) into its 8
// hextets. Returns null if it isn't valid IPv6.
const expandIPv6 = (ip) => {
  if (!net.isIPv6(ip)) return null;
  // Strip a zone id ("fe80::1%eth0") - irrelevant to identity.
  const addr = ip.split('%')[0];
  let head = addr;
  let tail = '';
  if (addr.includes('::')) [head, tail] = addr.split('::');
  const headParts = head ? head.split(':') : [];
  const tailParts = tail ? tail.split(':') : [];

  // A trailing dotted IPv4 (::ffff:1.2.3.4) counts as two hextets.
  const toHextets = (parts) =>
    parts.flatMap((p) => {
      if (p.includes('.')) {
        const [a, b, c, d] = p.split('.').map(Number);
        return [((a << 8) | b).toString(16), ((c << 8) | d).toString(16)];
      }
      return [p];
    });

  const h = toHextets(headParts);
  const t = toHextets(tailParts);
  const missing = 8 - h.length - t.length;
  return [...h, ...Array(Math.max(missing, 0)).fill('0'), ...t].map((x) => x.padStart(4, '0'));
};

// One stable identity per real client network:
//  - IPv4 -> as-is
//  - IPv4-mapped IPv6 (::ffff:1.2.3.4) -> the IPv4 address, so the same
//    client can't get two buckets depending on how the socket reports it
//  - IPv6 -> its /64, since a single household/host is typically handed a
//    whole /64 and could otherwise rotate through 2^64 addresses to
//    escape any per-address limit
const ipKey = (ip) => {
  if (!ip) return 'unknown';
  const hextets = expandIPv6(ip);
  if (!hextets) return ip; // IPv4 (or unparseable - leave untouched)
  const isMappedV4 = hextets.slice(0, 5).every((h) => h === '0000') && hextets[5] === 'ffff';
  if (isMappedV4) {
    const hi = parseInt(hextets[6], 16);
    const lo = parseInt(hextets[7], 16);
    return `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;
  }
  return `${hextets.slice(0, 4).join(':')}::/64`;
};

// For routes behind authenticate: one bucket per user. Falls back to the
// network identity if there is somehow no user, so a limiter is never
// left without a key.
const keyByUserOrIp = (req) => (req.user?.id ? `user:${req.user.id}` : `ip:${ipKey(req.ip)}`);

// For unauthenticated routes (login, signup): one bucket per network.
const keyByIp = (req) => `ip:${ipKey(req.ip)}`;

module.exports = { ipKey, keyByUserOrIp, keyByIp };
