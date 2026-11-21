// Tests use made-up picture hosts such as img.example.test, which do not exist. The app now checks where a picture URL points before downloading
// it, and that check looks the name up. This answers for those made-up hosts with an ordinary public address, so those tests exercise the
// download itself. Anything else (and any real private address) is still looked up for real, so the guard is not weakened for other tests.
const dns = require('dns').promises;

const realLookup = dns.lookup;
const FAKE_HOST = /\.(test|example)$/i;

const install = () => {
  dns.lookup = (host, opts) => (FAKE_HOST.test(String(host))
    ? Promise.resolve(opts && opts.all ? [{ address: '93.184.216.34', family: 4 }] : { address: '93.184.216.34', family: 4 })
    : realLookup.call(dns, host, opts));
};
const restore = () => { dns.lookup = realLookup; };

module.exports = { install, restore };
