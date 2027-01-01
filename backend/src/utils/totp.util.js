// Time-based one-time codes (RFC 6238: SHA-1, 30 seconds, 6 digits), which every authenticator app reads. Node's crypto does all of it.
const crypto = require('crypto');

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const STEP_SECONDS = 30;

const base32Encode = (buffer) => {
  let bits = 0; let value = 0; let out = '';
  for (const byte of buffer) {
    value = (value << 8) | byte; bits += 8;
    while (bits >= 5) { out += ALPHABET[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
};
const base32Decode = (text) => {
  let bits = 0; let value = 0; const out = [];
  for (const char of String(text).toUpperCase().replace(/[^A-Z2-7]/g, '')) {
    value = (value << 5) | ALPHABET.indexOf(char); bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
};

const generateSecret = () => base32Encode(crypto.randomBytes(20));
const stepAt = (now = Date.now()) => Math.floor(now / 1000 / STEP_SECONDS);

const codeForStep = (secret, step) => {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = crypto.createHmac('sha1', base32Decode(secret)).update(counter).digest();
  const at = mac[mac.length - 1] & 15;
  return String((mac.readUInt32BE(at) & 0x7fffffff) % 1000000).padStart(6, '0');
};
const codeAt = (secret, now = Date.now()) => codeForStep(secret, stepAt(now));

// -> the time step the code belongs to, or null. One step either side allows for a phone clock that is a little out.
const verify = (secret, code, now = Date.now()) => {
  const given = String(code || '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(given)) return null;
  const current = stepAt(now);
  for (const step of [current, current - 1, current + 1]) {
    if (crypto.timingSafeEqual(Buffer.from(codeForStep(secret, step)), Buffer.from(given))) return step;
  }
  return null;
};

const otpauthUrl = ({ secret, account, issuer = 'AI-Market Admin' }) => `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(account)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=${STEP_SECONDS}`;

module.exports = { generateSecret, codeAt, verify, otpauthUrl, base32Encode, base32Decode, STEP_SECONDS };
