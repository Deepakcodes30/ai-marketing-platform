require('../helpers/env');
const { test, describe, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const util = require('util');
const fs = require('fs');
const path = require('path');
const axios = require('axios');
const { logHttpError, summarizeHttpError, redactMessage } = require('../../src/utils/httpErrorLog.util');

const TOKEN = 'EAAGm0PX4ZCpsBAKZCtoLongMetaAccessTokenValue1234567890abcdef';
const SECRETS = ['Acme Skincare Pvt Ltd', 'priya.sharma@acme.test', TOKEN, 'act_998877665544', '+91 98765 43210', 'Serum for sensitive skin'];

// A real axios error, built the way a failing Graph API call produces it: the token is in the query string AND the Authorization header, and the response body
// echoes names and contact details.
const metaError = async () => {
  const adapter = async (config) => {
    const response = { status: 400, statusText: 'Bad Request', headers: {}, config, data: { error: { message: `(#100) Invalid parameter for ${SECRETS[0]}: ${SECRETS[1]} access_token=${TOKEN}`, type: 'OAuthException', code: 100, error_subcode: 33, fbtrace_id: 'AbCdEf123', error_user_msg: `Phone ${SECRETS[4]}` }, echoed: SECRETS[5] } };
    throw new axios.AxiosError('Request failed with status code 400', 'ERR_BAD_REQUEST', config, {}, response);
  };
  try { await axios.get('https://graph.facebook.com/v21.0/act_998877665544/campaigns', { params: { access_token: TOKEN }, headers: { Authorization: `Bearer ${TOKEN}` }, adapter }); } catch (e) { return e; }
  return null;
};

let lines; let realError;
beforeEach(() => { lines = []; realError = console.error; console.error = (...a) => lines.push(a.map((x) => (typeof x === 'string' ? x : util.inspect(x, { depth: 6 }))).join(' ')); });
afterEach(() => { console.error = realError; });
const out = () => lines.join('\n');

describe('logHttpError', () => {
  test('keeps the service, call, status and the platform\'s error codes, and none of the body, token or contact details', async () => {
    const err = await metaError();
    logHttpError('[metaAds] sync failed for ad account 12', err, { adAccountId: 12 });
    const e = JSON.parse(lines[0]);
    assert.equal(e.event, 'http_error');
    assert.equal(e.status, 400);
    assert.equal(e.service, 'graph.facebook.com');
    assert.equal(e.method, 'GET');
    assert.equal(e.path, '/v21.0/act_998877665544/campaigns', 'path kept, query string (with the token) dropped');
    assert.equal(e.apiCode, 100); assert.equal(e.apiType, 'OAuthException'); assert.equal(e.apiSubcode, 33); assert.equal(e.traceId, 'AbCdEf123');
    assert.equal(e.adAccountId, 12);
    for (const secret of ['Acme', 'priya', TOKEN, 'EAAG', '98765', 'Serum']) assert.ok(!out().includes(secret), `leaked ${secret}`);
  });
  test('Google Ads error codes are extracted by name', () => {
    const err = Object.assign(new Error('x'), { isAxiosError: true, config: { url: 'https://googleads.googleapis.com/v21/customers/123/googleAds:mutate', method: 'post' }, response: { status: 403, data: { error: { code: 403, status: 'PERMISSION_DENIED', message: 'The caller does not have permission', details: [{ errors: [{ errorCode: { authorizationError: 'USER_PERMISSION_DENIED' }, message: 'User doesn\'t have permission to access customer Acme' }] }] } } } });
    const s = summarizeHttpError(err);
    assert.deepEqual(s.googleErrorCodes, ['authorizationError:USER_PERMISSION_DENIED']);
    assert.equal(s.apiType, 'PERMISSION_DENIED');
    assert.equal(s.method, 'POST');
    assert.ok(!JSON.stringify(s).includes('Acme'));
  });
  test('OAuth-style errors keep the code only', () => {
    const s = summarizeHttpError({ response: { status: 400, data: { error: 'invalid_grant', error_description: 'Token has been expired or revoked for user priya@acme.test' } } });
    assert.equal(s.oauthError, 'invalid_grant');
    assert.ok(!JSON.stringify(s).includes('priya@acme.test'));
  });
  test('network errors (no response) and plain errors still log usefully', () => {
    assert.equal(summarizeHttpError(Object.assign(new Error('timeout of 5000ms exceeded'), { code: 'ECONNABORTED', config: { url: 'https://graph.facebook.com/x' } })).code, 'ECONNABORTED');
    assert.equal(summarizeHttpError(new TypeError('boom')).errorType, 'TypeError');
    for (const v of [null, undefined, 'str', 7]) assert.doesNotThrow(() => summarizeHttpError(v));
  });
  test('ids that are not plain tokens or numbers are dropped, and the description cannot smuggle a token', () => {
    logHttpError(`failed with access_token=${TOKEN}`, new Error('x'), { ok: 5, bad: { nested: 'object' }, evil: 'a\nb c "quoted"' });
    const e = JSON.parse(lines[0]);
    assert.equal(e.ok, 5); assert.equal(e.bad, undefined); assert.equal(e.evil, undefined);
    assert.ok(!out().includes(TOKEN));
  });
});

describe('redactMessage', () => {
  test('removes emails, URL paths, bearer tokens, key=value secrets and long opaque strings', () => {
    const m = redactMessage(`Bad request for a@b.co at https://shop.example.com/orders/123?token=abc Bearer abc.def.ghi password=hunter2 key ${TOKEN}`);
    for (const frag of ['a@b.co', '/orders/123', 'abc.def', 'hunter2', TOKEN]) assert.ok(!m.includes(frag), frag);
    assert.match(m, /shop\.example\.com/);
  });
  test('keeps an ordinary sentence and truncates long ones', () => {
    assert.equal(redactMessage('Invalid parameter'), 'Invalid parameter');
    assert.ok(redactMessage('word '.repeat(200)).length <= 244);
    assert.equal(redactMessage(undefined), undefined);
  });
});

describe('a stray console.error(axiosError) is safe too', () => {
  test('inspect and JSON.stringify print the summary, not the request config or response body', async () => {
    const err = await metaError();
    console.error('[something] failed:', err);
    console.error(JSON.stringify(err));
    console.error(`${util.inspect(err, { depth: 10, showHidden: true })}`);
    for (const secret of ['Acme', 'priya', TOKEN, 'Bearer', 'Authorization', '98765', 'Serum', 'config']) assert.ok(!out().includes(secret), `leaked ${secret}`);
    assert.ok(out().includes('graph.facebook.com'));
  });
  test('the data is still there for code that needs it', async () => {
    const err = await metaError();
    assert.equal(err.response.data.error.code, 100);
    assert.equal(err.response.status, 400);
  });
});

describe('the codebase cannot drift back', () => {
  const files = [];
  const walk = (dir) => { for (const n of fs.readdirSync(dir)) { const p = path.join(dir, n); fs.statSync(p).isDirectory() ? walk(p) : p.endsWith('.js') && files.push(p); } };
  walk(path.join(__dirname, '..', '..', 'src'));
  test('no console call in src prints a response body or request config', () => {
    const offenders = [];
    for (const f of files) {
      fs.readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
        if (/console\.(error|warn|log|info|debug)\(/.test(line) && /(\.response\b|response\??\.data|err\.config|err\.request|err\.body|error\.body)/.test(line)) offenders.push(`${path.relative(process.cwd(), f)}:${i + 1}: ${line.trim()}`);
      });
    }
    assert.deepEqual(offenders, []);
  });
});
