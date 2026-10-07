require('../helpers/env');
const { test, describe, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const aiLog = require('../../src/utils/aiLog.util');
const { runWithRequestId } = require('../../src/utils/requestContext.util');
const requestId = require('../../src/middlewares/requestId.middleware');

const SECRET = 'Acme Corp Q4 strategy: undercut Globex by 18% in Mumbai, contact priya.sharma@acme.test https://acme.test/internal?token=abc123';

let lines; let realError;
beforeEach(() => { lines = []; realError = console.error; console.error = (...a) => lines.push(a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' ')); });
afterEach(() => { console.error = realError; });
const last = () => JSON.parse(lines[lines.length - 1]);

describe('failure()', () => {
  test('logs identity, kind and size, and never the response text', () => {
    runWithRequestId('req_abc12345', () => aiLog.failure({ operation: 'customerLanguage', kind: 'parse_failure', raw: `{"notes": "${SECRET}"` }));
    const e = last();
    assert.equal(e.event, 'ai_failure');
    assert.equal(e.requestId, 'req_abc12345');
    assert.equal(e.operation, 'customerLanguage');
    assert.equal(e.kind, 'parse_failure');
    assert.ok(e.provider && e.model);
    assert.equal(e.responseChars, `{"notes": "${SECRET}"`.length);
    assert.equal(e.responseBytes, Buffer.byteLength(`{"notes": "${SECRET}"`));
    assert.match(e.responseFingerprint, /^[0-9a-f]{12}$/);
    for (const fragment of ['Acme', 'Globex', 'priya', 'acme.test', 'token=abc123', 'Mumbai', '18%']) assert.ok(!lines.join('\n').includes(fragment), `leaked "${fragment}"`);
  });
  test('describes a truncated response structurally', () => {
    aiLog.failure({ operation: 'x', kind: 'parse_failure', raw: '{"items": [{"a": 1}, {"a": 2' });
    assert.equal(last().structure.likelyTruncated, true);
    assert.equal(last().structure.startsWith, 'object');
    assert.equal(last().structure.bracketsBalanced, false);
  });
  test('recognises prose, code fences and empty output', () => {
    aiLog.failure({ operation: 'x', kind: 'parse_failure', raw: 'Sure! Here is the plan you asked for.' });
    assert.equal(last().structure.startsWith, 'prose');
    aiLog.failure({ operation: 'x', kind: 'parse_failure', raw: '```json\n{"a":1}\n```\ntrailing words' });
    assert.equal(last().structure.hasCodeFence, true);
    aiLog.failure({ operation: 'x', kind: 'parse_failure', raw: '   ' });
    assert.equal(last().structure.empty, true);
    aiLog.failure({ operation: 'x', kind: 'parse_failure', raw: undefined });
    assert.equal(last().responseChars, 0);
  });
  test('a developer detail and extra non-content facts are included; the operation name cannot carry content', () => {
    aiLog.failure({ operation: 'productImport', kind: 'invalid_shape', detail: 'no product name', extra: { urlHost: 'shop.example.com' } });
    assert.equal(last().detail, 'no product name');
    assert.equal(last().urlHost, 'shop.example.com');
    aiLog.failure({ operation: `bad\nname ${SECRET}`, kind: 'parse_failure', raw: 'x' });
    assert.equal(last().operation, 'unknown');
  });
  test('output is exactly one JSON line per failure', () => {
    aiLog.failure({ operation: 'a', kind: 'parse_failure', raw: 'line1\nline2\n' + SECRET });
    assert.equal(lines.length, 1);
    assert.doesNotThrow(() => JSON.parse(lines[0]));
  });
  test('with capture off (the default) nothing is stored', async () => {
    const result = await aiLog.failure({ operation: 'a', kind: 'parse_failure', raw: SECRET });
    assert.equal(result, undefined);
  });
});

describe('describeProviderError()', () => {
  test('keeps only type, status and the provider request id', () => {
    const err = Object.assign(new Error(`400 ${SECRET}`), { name: 'BadRequestError', status: 400, error: { type: 'invalid_request_error', message: SECRET }, headers: { 'request-id': 'req_011CABC' }, body: SECRET });
    const info = aiLog.describeProviderError(err);
    assert.deepEqual(info, { errorType: 'invalid_request_error', status: 400, providerRequestId: 'req_011CABC' });
    assert.ok(!JSON.stringify(info).includes('Acme'));
  });
  test('rejects values that are not plain tokens', () => {
    const info = aiLog.describeProviderError({ name: 'Weird name with spaces and secrets', code: SECRET });
    assert.equal(info.errorType, 'Error');
  });
  test('survives junk', () => { for (const v of [null, undefined, 'str', 42, {}]) assert.doesNotThrow(() => aiLog.describeProviderError(v)); });
});

describe('hostOf()', () => {
  test('keeps the host only', () => {
    assert.equal(aiLog.hostOf('https://shop.example.com/p/secret-item?token=abc'), 'shop.example.com');
    assert.equal(aiLog.hostOf('not a url'), undefined);
  });
});

describe('request id middleware', () => {
  const run = (header) => { const res = { h: {}, setHeader(k, v) { this.h[k] = v; } }; const req = { get: () => header }; let seen; requestId(req, res, () => { seen = require('../../src/utils/requestContext.util').getRequestId(); }); return { req, res, seen }; };
  test('generates an id, exposes it on the request and response, and makes it available to logging', () => {
    const { req, res, seen } = run(undefined);
    assert.match(req.id, /^req_[0-9a-f]{16}$/);
    assert.equal(res.h['X-Request-Id'], req.id);
    assert.equal(seen, req.id);
  });
  test('accepts a plain inbound id', () => assert.equal(run('abcd1234-efgh').req.id, 'abcd1234-efgh'));
  test('replaces an inbound id that could forge a log line', () => {
    for (const bad of ['short', 'has space in it 12345', 'new\nline_12345678', 'x'.repeat(200), '<script>alert(1)</script>']) assert.match(run(bad).req.id, /^req_/, bad);
  });
});

describe('the codebase cannot drift back to logging raw AI output', () => {
  const files = [];
  const walk = (dir) => { for (const n of fs.readdirSync(dir)) { const p = path.join(dir, n); fs.statSync(p).isDirectory() ? walk(p) : p.endsWith('.js') && files.push(p); } };
  walk(path.join(__dirname, '..', '..', 'src'));
  test('no console call in src passes AI response variables or the word "Raw:"', () => {
    const offenders = [];
    for (const f of files) {
      fs.readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
        if (/console\.(error|warn|log|info|debug)\(/.test(line) && (/\bRaw( response)?( was)?:/.test(line) || /,\s*(raw|rawText|rawResponse|extracted|aiText|aiResponse)\s*[,)]/.test(line) || /Parsed response was/.test(line))) offenders.push(`${path.relative(process.cwd(), f)}:${i + 1}: ${line.trim()}`);
      });
    }
    assert.deepEqual(offenders, []);
  });
  test('no error message embeds a slice of the response', () => {
    const offenders = [];
    for (const f of files) fs.readFileSync(f, 'utf8').split('\n').forEach((line, i) => { if (/new (App)?Error\(.*\braw\.(slice|substring)/.test(line)) offenders.push(`${path.relative(process.cwd(), f)}:${i + 1}`); });
    assert.deepEqual(offenders, []);
  });
});
