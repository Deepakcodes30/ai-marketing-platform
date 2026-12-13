const crypto = require('crypto');
const env = require('../config/env');

const ALGORITHM = 'aes-256-gcm';

// What is stored, and how a key can be replaced without losing anything.
//
//   v2:<keyId>:<iv>:<authTag>:<ciphertext>     (all hex; the current format)
//   <iv>:<authTag>:<ciphertext>                (the original format, no key named; still readable)
//
// The key ring is ENCRYPTION_KEY (the key everything new is written with) plus ENCRYPTION_PREVIOUS_KEYS (older keys, comma-separated, only ever used to READ).
// A key's id is a short fingerprint of the key itself (it reveals nothing useful about the key), so there is nothing to keep in step by hand.
// To rotate: put the new key in ENCRYPTION_KEY and the old one in ENCRYPTION_PREVIOUS_KEYS, deploy, run scripts/rotate-encryption-key.js --apply
// (it re-encrypts every stored value with the new key), and only when it reports nothing is left on an old key remove the old key. See DEPLOY.md.
const HEX64 = /^[0-9a-f]{64}$/i;
const VERSION = 'v2';

const GENERATE = 'Generate one with: node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'hex\'))"';
const fail = (code, message) => Object.assign(new Error(message), { code });

const idOf = (hex) => crypto.createHash('sha256').update(`token-key-id:${hex.toLowerCase()}`).digest('hex').slice(0, 8);
const entry = (hex) => ({ id: idOf(hex), key: Buffer.from(hex, 'hex') });

const splitList = (v) => String(v || '').split(/[\s,;]+/).filter(Boolean);

let cache = null;
// { current, all: [current, ...previous] }. Built from the settings each time they change (tests and the rotation script may change them); throws a plain-words error for a bad ring.
const ring = () => {
  const cur = env.encryptionKey; const prev = env.encryptionPreviousKeys || '';
  if (cache && cache.cur === cur && cache.prev === prev) return cache.value;
  if (!cur || !HEX64.test(cur)) throw fail('ENCRYPTION_KEY_INVALID', `ENCRYPTION_KEY is missing or invalid - must be a 64-character hex string (32 bytes). ${GENERATE}`);
  const current = entry(cur); const all = [current];
  splitList(prev).forEach((hex, i) => {
    if (!HEX64.test(hex)) throw fail('ENCRYPTION_KEY_INVALID', `ENCRYPTION_PREVIOUS_KEYS entry ${i + 1} is not a 64-character hex string. Remove it, or fix it.`);
    const e = entry(hex);
    if (all.some((k) => k.id === e.id)) throw fail('ENCRYPTION_KEY_INVALID', `ENCRYPTION_PREVIOUS_KEYS entry ${i + 1} is the same key as another one in the ring (or as ENCRYPTION_KEY). List each old key once, and not the current one.`);
    all.push(e);
  });
  cache = { cur, prev, value: { current, all } };
  return cache.value;
};

// Fails early, in plain words, when the keys are set but cannot work. Nothing is read or written.
const assertKeyRing = () => { ring(); return true; };
const currentKeyId = () => ring().current.id;
const previousKeyCount = () => ring().all.length - 1;

const seal = (key, plaintext) => {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  return { iv, tag: cipher.getAuthTag(), encrypted };
};
const open = (key, iv, tag, encrypted) => {
  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
};

// Always written with the CURRENT key and says which key that is.
const encrypt = (plaintext) => {
  const { current } = ring();
  const { iv, tag, encrypted } = seal(current.key, plaintext);
  return `${VERSION}:${current.id}:${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
};

// -> { keyId: string|null, iv, tag, data } or throws. keyId null = the original format (the key is not named).
const parse = (stored) => {
  if (typeof stored !== 'string' || !stored) throw fail('ENCRYPTED_VALUE_INVALID', 'The stored value is empty or is not text, so it cannot be decrypted.');
  const parts = stored.split(':');
  const hex = (s) => /^[0-9a-f]*$/i.test(s) && s.length % 2 === 0;
  if (parts.length === 5 && parts[0] === VERSION && /^[0-9a-f]{8}$/.test(parts[1]) && parts.slice(2).every(hex)) return { keyId: parts[1], iv: Buffer.from(parts[2], 'hex'), tag: Buffer.from(parts[3], 'hex'), data: Buffer.from(parts[4], 'hex') };
  if (parts.length === 3 && parts.every(hex)) return { keyId: null, iv: Buffer.from(parts[0], 'hex'), tag: Buffer.from(parts[1], 'hex'), data: Buffer.from(parts[2], 'hex') };
  throw fail('ENCRYPTED_VALUE_INVALID', 'The stored value is not in a format this server wrote, so it cannot be decrypted.');
};

const decrypt = (stored) => {
  const p = parse(stored); const { all } = ring();
  if (p.keyId) {
    const k = all.find((x) => x.id === p.keyId);
    if (!k) throw fail('ENCRYPTION_KEY_UNKNOWN', `This value was encrypted with key ${p.keyId}, which is not in the key ring. Put that key in ENCRYPTION_PREVIOUS_KEYS.`);
    return open(k.key, p.iv, p.tag, p.data);
  }
  // The original format does not name its key: try the current key first, then the old ones. A wrong key never "decrypts" (the tag check fails), so the first success is the right one.
  for (const k of all) { try { return open(k.key, p.iv, p.tag, p.data); } catch { /* not this key */ } }
  throw fail('ENCRYPTION_KEY_UNKNOWN', `This value (original format) could not be decrypted with any of the ${all.length} key(s) in the ring. Was ENCRYPTION_KEY changed without keeping the old one in ENCRYPTION_PREVIOUS_KEYS?`);
};

// Which key a stored value is on: its id, or 'original' for the old format (so it must be re-encrypted before the old key can go). Never decrypts.
const keyIdOf = (stored) => { try { return parse(stored).keyId || 'original'; } catch { return 'unreadable'; } };
// True when the value should be re-encrypted: original format, or written with a key other than the current one.
const needsRekey = (stored) => { const id = keyIdOf(stored); return id !== 'unreadable' && id !== currentKeyId(); };

module.exports = { encrypt, decrypt, needsRekey, keyIdOf, currentKeyId, previousKeyCount, assertKeyRing };
