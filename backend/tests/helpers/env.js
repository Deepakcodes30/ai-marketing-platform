// MUST be the first thing every test file requires. It points the app at the TEST database, gives it throwaway secrets (never the real ones from .env, which dotenv will not override),
// and makes any attempt to reach the real internet fail loudly - a test must never touch Meta, Google, an AI provider, or anyone's real data.
const crypto = require('crypto');
const http = require('http');
const https = require('https');

const e = process.env;
e.NODE_ENV = 'test';
e.DB_HOST = e.TEST_DB_HOST || '127.0.0.1';
e.DB_PORT = e.TEST_DB_PORT || '3306';
e.DB_USER = e.TEST_DB_USER || 'root';
e.DB_PASSWORD = e.TEST_DB_PASSWORD ?? '';
e.DB_NAME = e.TEST_DB_NAME || 'ai_marketing_test';
if (!/test/i.test(e.DB_NAME)) throw new Error(`Refusing to run tests against "${e.DB_NAME}" - the test database name must contain "test".`);

e.JWT_ACCESS_SECRET = 'test-access-secret-0123456789abcdef0123456789abcdef';
e.JWT_REFRESH_SECRET = 'test-refresh-secret-0123456789abcdef0123456789abcdef';
e.JWT_ACCESS_EXPIRY = '15m';
e.JWT_REFRESH_EXPIRY = '30d';
e.ENCRYPTION_KEY = crypto.createHash('sha256').update('test-encryption-key').digest('hex');
e.RATE_LIMIT_STORE = 'memory';
e.CLIENT_URL = 'http://localhost:3000';
e.APP_URL = 'http://localhost:5000';
for (const k of ['ANTHROPIC_API_KEY', 'GEMINI_API_KEY', 'FAL_KEY', 'CLOUDINARY_API_KEY', 'CLOUDINARY_API_SECRET', 'META_APP_SECRET', 'GOOGLE_ADS_CLIENT_SECRET', 'GOOGLE_ADS_DEVELOPER_TOKEN', 'TTS_GOOGLE_API_KEY']) e[k] = `test-${k.toLowerCase()}`;
e.STORAGE_PROVIDER = 'local';
e.AI_PROVIDER = e.AI_PROVIDER || 'gemini';
e.AI_METERING = e.AI_METERING || 'false'; // tests that are about metering switch it on themselves

// ---- no real network. Local addresses are allowed (the app under test, the database); everything else throws.
const LOCAL = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);
const hostOf = (args) => {
  const [a, b] = args;
  if (typeof a === 'string') { try { return new URL(a).hostname; } catch { return a; } }
  if (a instanceof URL) return a.hostname;
  return (a && (a.hostname || a.host)) || (b && (b.hostname || b.host)) || '';
};
for (const mod of [http, https]) {
  for (const fn of ['request', 'get']) {
    const orig = mod[fn];
    mod[fn] = function guarded(...args) {
      const host = String(hostOf(args)).replace(/:\d+$/, '');
      if (!LOCAL.has(host)) throw new Error(`NETWORK BLOCKED in tests: ${mod === https ? 'https' : 'http'}.${fn} to "${host}". Stub axios in the test instead.`);
      return orig.apply(this, args);
    };
  }
}
const realFetch = globalThis.fetch;
globalThis.fetch = (input, init) => {
  const host = new URL(typeof input === 'string' ? input : input.url).hostname;
  if (!LOCAL.has(host)) return Promise.reject(new Error(`NETWORK BLOCKED in tests: fetch to "${host}"`));
  return realFetch(input, init);
};

module.exports = {};
