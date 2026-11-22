// A signed note the server attaches to copy it generated and quality-checked. The browser holds the generated text while the person reads it, then sends it back to be
// saved; the token lets the server recognise its own verdict (and the exact text it was about) without trusting the browser to say "passed". Change one character of
// the text and the token no longer matches, so edited text is never labelled as the text that was checked.
const crypto = require('crypto');
const env = require('../config/env');

const TTL_MS = 48 * 60 * 60 * 1000;
const key = () => crypto.createHash('sha256').update(`quality-token:${env.jwt.accessSecret || env.encryptionKey || 'dev'}`).digest();
const b64 = (buf) => Buffer.from(buf).toString('base64url');

const textHash = (text, hashtags) => crypto.createHash('sha256').update(`${String(text || '').trim()}\u0000${(hashtags || []).join(' ')}`).digest('hex').slice(0, 32);

// info: { status, evaluationId, provenance }
const sign = ({ organizationId, text, hashtags, status, evaluationId, provenance }) => {
  const payload = b64(JSON.stringify({ o: Number(organizationId), h: textHash(text, hashtags), s: status, e: evaluationId || null, p: provenance || null, x: Date.now() + TTL_MS }));
  const mac = b64(crypto.createHmac('sha256', key()).update(payload).digest());
  return `${payload}.${mac}`;
};

// -> { status, evaluationId, provenance, sameText } or null when the token is missing, forged, expired or for another workspace
const verify = (token, { organizationId, text, hashtags }) => {
  if (typeof token !== 'string' || !token.includes('.')) return null;
  const [payload, mac] = token.split('.');
  const expected = b64(crypto.createHmac('sha256', key()).update(payload).digest());
  const a = Buffer.from(mac || ''); const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  let data;
  try { data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')); } catch { return null; }
  if (!data || data.o !== Number(organizationId) || !(data.x > Date.now())) return null;
  return { status: data.s, evaluationId: data.e, provenance: data.p, sameText: data.h === textHash(text, hashtags) };
};

module.exports = { sign, verify, textHash };
