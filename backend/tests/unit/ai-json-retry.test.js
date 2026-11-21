const { test, describe, afterEach } = require('node:test');
const assert = require('node:assert/strict');
require('../helpers/env');
const { generateJsonText, wantsJson, isUsable, retryOptions, RETRY_REMINDER } = require('../../src/services/ai/jsonRetry');

describe('isUsable', () => {
  test('needs an object or array', () => {
    assert.equal(isUsable('{"a":1}'), true);
    assert.equal(isUsable('[1]'), true);
    for (const bad of ['', 'sorry, I cannot', '{"a":', undefined, null]) assert.equal(isUsable(bad), false);
  });
  test('with an object schema, every required key must be present and not null', () => {
    const schema = { type: 'object', required: ['hooks'] };
    assert.equal(isUsable('{"hooks":[]}', schema), true);
    assert.equal(isUsable('{"other":1}', schema), false);
    assert.equal(isUsable('{"hooks":null}', schema), false);
    assert.equal(isUsable('[{"hooks":1}]', schema), false);
  });
  test('a schema with nothing required accepts any object', () => {
    assert.equal(isUsable('{}', { type: 'object', properties: {} }), true);
  });
});

describe('retryOptions', () => {
  test('adds the reminder, gives more room, keeps everything else', () => {
    const o = retryOptions({ system: 's', prompt: 'p', maxTokens: 1000, schema: { type: 'object' }, thinking: 'low' });
    assert.ok(o.prompt.startsWith('p\n\n') && o.prompt.endsWith(RETRY_REMINDER));
    assert.equal(o.maxTokens, 1500);
    assert.equal(o.system, 's');
    assert.deepEqual(o.schema, { type: 'object' });
    assert.equal(o.thinking, 'low');
  });
  test('the larger budget is capped, and an already larger one is never reduced', () => {
    assert.equal(retryOptions({ prompt: 'p', maxTokens: 12000 }).maxTokens, 16000);
    assert.equal(retryOptions({ prompt: 'p', maxTokens: 20000 }).maxTokens, 20000);
    assert.equal(retryOptions({ prompt: 'p' }).maxTokens, 6144);
  });
});

describe('generateJsonText', () => {
  const run = (replies, options = { json: true, prompt: 'p', maxTokens: 100 }) => {
    const seen = []; const events = [];
    const call = async (o) => { seen.push(o); const r = replies[seen.length - 1]; if (r instanceof Error) throw r; return r; };
    return generateJsonText({ options, call, onRetry: (i) => events.push(i) }).then((out) => ({ out, seen, events }));
  };

  test('a usable first reply is returned with no second call', async () => {
    const { out, seen, events } = await run(['{"a":1}']);
    assert.equal(out, '{"a":1}'); assert.equal(seen.length, 1); assert.deepEqual(events, []);
  });
  test('an unusable first reply is retried once, and the good second reply is used', async () => {
    const { out, seen, events } = await run(['{"a":', '{"a":1}']);
    assert.equal(out, '{"a":1}'); assert.equal(seen.length, 2);
    assert.match(seen[1].prompt, /could not be read/); assert.equal(seen[1].maxTokens, 150);
    assert.deepEqual(events, [{ recovered: true, failed: false }]);
  });
  test('never more than one retry', async () => {
    const { out, seen, events } = await run(['nope', 'still nope', '{"a":1}']);
    assert.equal(seen.length, 2); assert.equal(out, 'nope');
    assert.deepEqual(events, [{ recovered: false, failed: false }]);
  });
  test('a retry that errors hands back the first reply, so the caller sees what it always saw', async () => {
    const { out, events } = await run(['{"a":', new Error('rate limited')]);
    assert.equal(out, '{"a":'); assert.deepEqual(events, [{ recovered: false, failed: true }]);
  });
  test('a first error is not caught: it reaches the caller untouched', async () => {
    await assert.rejects(run([new Error('boom')]), /boom/);
  });
  test('a missing required key counts as unusable', async () => {
    const options = { schema: { type: 'object', required: ['captions'] }, prompt: 'p' };
    const { out, seen } = await run(['{"oops":1}', '{"captions":[]}'], options);
    assert.equal(seen.length, 2); assert.equal(out, '{"captions":[]}');
  });
  test('when neither reply is usable, the one that at least parses is kept', async () => {
    const options = { schema: { type: 'object', required: ['k'] }, prompt: 'p' };
    const { out } = await run(['garbage', '{"other":1}'], options);
    assert.equal(out, '{"other":1}');
  });
  test('only calls that asked for JSON are retried', () => {
    assert.equal(wantsJson({ json: true }), true);
    assert.equal(wantsJson({ schema: {} }), true);
    assert.equal(wantsJson({ prompt: 'x' }), false);
    assert.equal(wantsJson(undefined), false);
  });
});

// Through the real entry point (Gemini is the provider in tests), with the network call stubbed.
describe('ai.generateText end to end', () => {
  const gemini = require('../../src/services/ai/gemini.provider');
  const meter = require('../../src/services/metering/aiMeter.service');
  const ai = require('../../src/services/ai');
  const originals = {};
  const stub = (obj, key, fn) => { originals[key] = [obj, obj[key]]; obj[key] = fn; };
  afterEach(() => { for (const key of Object.keys(originals)) { const [obj, value] = originals[key]; obj[key] = value; delete originals[key]; } });

  const reply = (text, usage) => ({ candidates: [{ finishReason: 'STOP' }], text, usageMetadata: usage || { promptTokenCount: 10, candidatesTokenCount: 5 } });

  test('an unreadable JSON reply is retried; each attempt is metered under the same feature', async () => {
    const requests = []; const recorded = [];
    stub(gemini.client.models, 'generateContent', async (req) => { requests.push(req); return requests.length === 1 ? reply('{"hooks":[') : reply('{"hooks":[]}'); });
    stub(meter, 'record', (row) => recorded.push(row));
    const errors = []; const origError = console.error; console.error = (l) => errors.push(l);
    try {
      const out = await ai.generateText({ json: true, prompt: 'p', system: 's', maxTokens: 400, operation: 'testFeature' });
      assert.equal(out, '{"hooks":[]}');
    } finally { console.error = origError; }
    assert.equal(requests.length, 2);
    assert.match(String(requests[1].contents), /could not be read/);
    assert.deepEqual(recorded.map((r) => [r.operation, r.status]), [['testFeature', 'ok'], ['testFeature', 'ok']]);
    const retryLog = errors.map((l) => { try { return JSON.parse(l); } catch { return null; } }).find((e) => e && e.event === 'ai_json_retry');
    assert.ok(retryLog && retryLog.recovered === true && retryLog.operation === 'testFeature');
    assert.equal(JSON.stringify(retryLog).includes('hooks'), false, 'the log line carries no model output');
  });

  test('a plain-text call is never retried, whatever it returns', async () => {
    const requests = [];
    stub(gemini.client.models, 'generateContent', async (req) => { requests.push(req); return reply('not json at all'); });
    stub(meter, 'record', () => {});
    assert.equal(await ai.generateText({ prompt: 'p', operation: 'plain' }), 'not json at all');
    assert.equal(requests.length, 1);
  });
});
