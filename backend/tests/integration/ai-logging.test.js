const h = require('../helpers/db');
const { start } = require('../helpers/http');
const { test, describe, before, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const env = require('../../src/config/env');
const ai = require('../../src/services/ai');
const anthropic = require(`../../src/services/ai/${env.ai.provider === 'anthropic' ? 'anthropic' : 'gemini'}.provider`); // whichever provider is active
const { analyzeLanguage } = require('../../src/services/customerLanguage.service');
const capture = require('../../src/services/aiDebugCapture.service');
const { runWithRequestId } = require('../../src/utils/requestContext.util');
const aiLog = require('../../src/utils/aiLog.util');

const SECRET = 'Acme Corp Q4 strategy: undercut Globex by 18% in Mumbai, priya.sharma@acme.test https://acme.test/internal?token=abc123';
let srv; let ws; let lines; let realError; const realGenerate = ai.generateText; const realProvider = anthropic.generateText;

before(async () => {
  srv = await start();
  ws = await h.makeWorkspace();
  for (let i = 0; i < 3; i += 1) await h.row('customer_language_entries', { organization_id: ws.org, content: `entry ${i}`, source_type: 'review' });
});
after(async () => { await srv.close(); await h.sequelize.close(); });
beforeEach(() => { lines = []; realError = console.error; console.error = (...a) => lines.push(a.map((x) => (x instanceof Error ? `${x.name}: ${x.message}\n${x.stack}\n${JSON.stringify(x)}` : typeof x === 'string' ? x : JSON.stringify(x))).join(' ')); });
afterEach(async () => {
  console.error = realError; ai.generateText = realGenerate; anthropic.generateText = realProvider;
  env.ai.debugCapture = false; env.ai.debugCaptureMaxChars = 64 * 1024; env.ai.debugCaptureTtlHours = 24;
  await h.models.AiDebugCapture.destroy({ where: {} });
});
const events = () => lines.filter((l) => l.startsWith('{')).map((l) => JSON.parse(l));
const everything = () => lines.join('\n');

const failParse = () => { ai.generateText = async () => `Here is my analysis for ${SECRET} (not JSON at all`; };

describe('a real service that fails to parse an AI response', () => {
  test('logs request id, operation, provider, model, kind, error shape and size, and none of the content', async () => {
    failParse();
    let error;
    await runWithRequestId('req_test0001', async () => { try { await analyzeLanguage(ws.org, ws.owner.id); } catch (e) { error = e; } });
    assert.equal(error.code, 'AI_PARSE_ERROR');
    const e = events().find((x) => x.event === 'ai_failure');
    assert.equal(e.requestId, 'req_test0001');
    assert.equal(e.operation, 'customerLanguage');
    assert.equal(e.kind, 'parse_failure');
    assert.ok(e.provider && e.model);
    assert.ok(e.responseChars > 50 && e.responseBytes >= e.responseChars);
    for (const fragment of ['Acme', 'Globex', 'priya', 'acme.test', 'abc123', 'Mumbai']) assert.ok(!everything().includes(fragment), `leaked "${fragment}"`);
    assert.ok(!JSON.stringify(error).includes('Acme') && !error.message.includes('Acme'));
  });
});

describe('a provider error', () => {
  test('is reduced to type, status and provider request id: the SDK error body (prompt and output) never reaches a log or a caller', async () => {
    anthropic.generateText = async () => { throw Object.assign(new Error(`400 ${JSON.stringify({ error: { message: SECRET } })}`), { name: 'BadRequestError', status: 400, error: { type: 'invalid_request_error', message: SECRET }, headers: { 'request-id': 'req_011CXYZ' }, requestBody: SECRET }); };
    let error;
    await runWithRequestId('req_test0002', async () => { try { await analyzeLanguage(ws.org, ws.owner.id); } catch (e) { error = e; } });
    assert.equal(error.code, 'AI_PROVIDER_ERROR', 'the service still answers with its own friendly error');
    const e = events().find((x) => x.event === 'ai_provider_error');
    assert.equal(e.requestId, 'req_test0002');
    assert.equal(e.errorType, 'invalid_request_error');
    assert.equal(e.status, 400);
    assert.equal(e.providerRequestId, 'req_011CXYZ');
    assert.ok(Number.isInteger(e.promptChars) && e.durationMs >= 0 && e.provider && e.model);
    assert.ok(!everything().includes('Acme'), 'not even the error object the service logs itself');
  });
  test('callers that catch it get a typed error without the provider message, body or cause', async () => {
    anthropic.generateText = async () => { throw Object.assign(new Error(SECRET), { status: 429, name: 'RateLimitError', body: SECRET }); };
    let error;
    try { await ai.generateText({ system: 's', prompt: 'p', maxTokens: 10 }); } catch (e) { error = e; }
    assert.equal(error.name, 'AiProviderError');
    assert.equal(error.status, 429);
    assert.equal(error.errorType, 'RateLimitError');
    assert.ok(!error.message.includes('Acme') && !JSON.stringify(error).includes('Acme') && error.cause === undefined && error.body === undefined);
  });
  test('a provider-written message (Gemini incomplete) passes through, because it holds no content', async () => {
    anthropic.generateText = async () => { throw Object.assign(new Error('Gemini generation did not complete normally (finishReason: MAX_TOKENS)'), { aiSafeMessage: true }); };
    await assert.rejects(ai.generateText({ prompt: 'p' }), /finishReason: MAX_TOKENS/);
  });
});

describe('explicit debug capture', () => {
  test('is off by default: nothing is stored', async () => {
    failParse();
    await analyzeLanguage(ws.org, ws.owner.id).catch(() => {});
    assert.equal(await h.models.AiDebugCapture.count(), 0);
  });
  test('when enabled, the raw response is stored ENCRYPTED, tied to the logged request id, and still absent from logs', async () => {
    env.ai.debugCapture = true;
    failParse();
    const failure = aiLog.failure; let pending;
    await runWithRequestId('req_test0003', async () => {
      const original = aiLog.failure;
      aiLog.failure = (a) => { pending = original(a); return pending; };
      try { await analyzeLanguage(ws.org, ws.owner.id).catch(() => {}); } finally { aiLog.failure = original; }
    });
    await pending;
    assert.equal(failure, aiLog.failure);
    const [stored] = await h.sequelize.query("SELECT payload, request_id, expires_at FROM ai_debug_captures WHERE request_id = 'req_test0003'", { type: 'SELECT' });
    assert.ok(stored, 'a row was written');
    assert.ok(!stored.payload.includes('Acme') && !stored.payload.includes('Globex'), 'the database holds ciphertext, not text');
    assert.match(stored.payload, /^v2:[0-9a-f]{8}:[0-9a-f]+:[0-9a-f]+:[0-9a-f]+$/);
    const hours = (new Date(stored.expires_at) - Date.now()) / 3600000;
    assert.ok(hours > 23 && hours < 25, 'expires in about 24 hours');
    const [row] = await capture.read('req_test0003');
    assert.ok(row.raw.includes('Acme Corp Q4 strategy'), 'an operator with the key can read it back');
    assert.equal(row.operation, 'customerLanguage');
    assert.ok(!everything().includes('Acme'), 'logs still contain none of it');
    assert.ok(events().some((x) => x.event === 'ai_debug_capture_stored' && x.requestId === 'req_test0003'));
  });
  test('stores at most the configured number of characters and says it was cut', async () => {
    env.ai.debugCapture = true; env.ai.debugCaptureMaxChars = 100;
    await capture.capture({ requestId: 'req_cap', operation: 'x', provider: 'p', model: 'm', kind: 'parse_failure', raw: 'A'.repeat(500) });
    const [row] = await capture.read('req_cap');
    assert.equal(row.raw.length, 100);
    assert.equal(row.truncated, true);
    assert.equal(row.responseChars, 500);
  });
  test('expired captures are unreadable immediately and deleted by purge', async () => {
    await capture.capture({ requestId: 'req_old', operation: 'x', kind: 'parse_failure', raw: 'secret text' });
    await h.models.AiDebugCapture.update({ expiresAt: new Date(Date.now() - 1000) }, { where: { requestId: 'req_old' } });
    assert.deepEqual(await capture.read('req_old'), []);
    assert.equal(await h.models.AiDebugCapture.count({ where: { requestId: 'req_old' } }), 1, 'still physically there until purged');
    assert.equal(await capture.purgeExpired(), 1);
    assert.equal(await h.models.AiDebugCapture.count({ where: { requestId: 'req_old' } }), 0);
  });
  test('writing a new capture also sweeps expired ones', async () => {
    await capture.capture({ requestId: 'req_old2', operation: 'x', kind: 'parse_failure', raw: 'a' });
    await h.models.AiDebugCapture.update({ expiresAt: new Date(Date.now() - 1000) }, { where: { requestId: 'req_old2' } });
    await capture.capture({ requestId: 'req_new', operation: 'x', kind: 'parse_failure', raw: 'b' });
    assert.equal(await h.models.AiDebugCapture.count({ where: { requestId: 'req_old2' } }), 0);
  });
  test('a broken capture store never breaks the request or leaks the text', async () => {
    env.ai.debugCapture = true;
    const realCreate = h.models.AiDebugCapture.create;
    h.models.AiDebugCapture.create = async () => { throw new Error(`db down while saving ${SECRET}`); };
    failParse();
    try {
      await assert.rejects(analyzeLanguage(ws.org, ws.owner.id), (e) => e.code === 'AI_PARSE_ERROR');
      await new Promise((r) => setTimeout(r, 100));
    } finally { h.models.AiDebugCapture.create = realCreate; }
    assert.ok(events().some((x) => x.event === 'ai_debug_capture_failed'));
    assert.ok(!everything().includes('Acme'));
  });
  test('there is no HTTP route that returns captures', async () => {
    await capture.capture({ requestId: 'req_http', operation: 'x', kind: 'parse_failure', raw: 'secret' });
    for (const p of ['/ai-debug', '/ai-debug-captures', '/admin/ai-debug']) {
      const r = await srv.call('GET', p, { token: ws.owner.token });
      assert.equal(r.status, 404, p);
    }
  });
});

describe('request ids on the API', () => {
  test('every response carries X-Request-Id, including errors, and a plain inbound id is kept', async () => {
    const r = await srv.call('GET', '/auth/me-does-not-exist');
    assert.match(r.headers.get('x-request-id'), /^req_[0-9a-f]{16}$/);
    const r2 = await srv.call('GET', '/auth/me-does-not-exist', { headers: { 'X-Request-Id': 'trace-12345678' } });
    assert.equal(r2.headers.get('x-request-id'), 'trace-12345678');
    const r3 = await srv.call('GET', '/auth/me-does-not-exist', { headers: { 'X-Request-Id': 'bad id with spaces' } });
    assert.match(r3.headers.get('x-request-id'), /^req_/);
  });
});
