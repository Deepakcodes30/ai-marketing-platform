const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
require('../helpers/env');
const { parseAiJson } = require('../../src/utils/parseAiJson.util');
const gemini = require('../../src/services/ai/gemini.provider');
const schemas = require('../../src/services/ai/schemas');
const { CONTENT_METRICS } = require('../../src/services/qualityJudge/rubrics');

describe('parseAiJson', () => {
  test('parses bare JSON, objects and arrays', () => {
    assert.deepEqual(parseAiJson('{"a":1}'), { a: 1 });
    assert.deepEqual(parseAiJson(' [1,2] '), [1, 2]);
  });
  test('strips markdown fences, with or without the json label', () => {
    assert.deepEqual(parseAiJson('```json\n{"a":1}\n```'), { a: 1 });
    assert.deepEqual(parseAiJson('```\n{"a":1}\n```'), { a: 1 });
  });
  test('cuts the JSON out of surrounding prose', () => {
    assert.deepEqual(parseAiJson('Sure! Here is the result:\n{"a":{"b":[1,2]}}\nHope that helps.'), { a: { b: [1, 2] } });
    assert.deepEqual(parseAiJson('Result: [{"x":1},{"x":2}] done'), [{ x: 1 }, { x: 2 }]);
  });
  test('returns null for anything that is not an object or array', () => {
    for (const bad of ['', 'no json here', '{"a":', '"just a string"', '42', 'null', undefined, null, 7, {}]) assert.equal(parseAiJson(bad), null, String(bad));
  });
  test('a truncated reply is still null, never half an object', () => {
    assert.equal(parseAiJson('{"captions":[{"platform":"instagram","text":"Hel'), null);
  });
});

describe('Gemini enforced output', () => {
  test('json alone sets the mime type; a schema adds the shape and implies json', () => {
    const j = gemini.buildConfig({ model: 'gemini-3.6-flash', maxTokens: 10, json: true });
    assert.equal(j.responseMimeType, 'application/json');
    assert.equal(j.responseJsonSchema, undefined);
    const s = gemini.buildConfig({ model: 'gemini-3.6-flash', maxTokens: 10, schema: schemas.hooks });
    assert.equal(s.responseMimeType, 'application/json');
    assert.deepEqual(s.responseJsonSchema, schemas.hooks);
  });
  test('plain text calls are untouched', () => {
    const c = gemini.buildConfig({ model: 'gemini-3.6-flash', maxTokens: 10 });
    assert.equal(c.responseMimeType, undefined);
    assert.equal(c.responseJsonSchema, undefined);
  });

  const stub = (impl) => {
    const original = gemini.client.models.generateContent;
    const calls = [];
    gemini.client.models.generateContent = async (req) => { calls.push(req); return impl(calls.length, req); };
    return { calls, restore: () => { gemini.client.models.generateContent = original; } };
  };
  const ok = (text) => ({ candidates: [{ finishReason: 'STOP' }], text, usageMetadata: {} });

  test('a schema the API rejects (400) is retried once as plain JSON mode', async () => {
    const s = stub((n) => { if (n === 1) throw Object.assign(new Error('bad schema'), { status: 400 }); return ok('{"hooks":[]}'); });
    const warn = console.warn; console.warn = () => {};
    try {
      const out = await gemini.generateText({ prompt: 'p', system: 's', schema: schemas.hooks });
      assert.equal(out, '{"hooks":[]}');
      assert.equal(s.calls.length, 2);
      assert.ok(s.calls[0].config.responseJsonSchema);
      assert.equal(s.calls[1].config.responseJsonSchema, undefined);
      assert.equal(s.calls[1].config.responseMimeType, 'application/json');
    } finally { s.restore(); console.warn = warn; }
  });
  test('other errors are not retried, and a 400 without a schema is not either', async () => {
    let s = stub(() => { throw Object.assign(new Error('quota'), { status: 429 }); });
    try { await assert.rejects(gemini.generateText({ prompt: 'p', schema: schemas.hooks }), /quota/); assert.equal(s.calls.length, 1); } finally { s.restore(); }
    s = stub(() => { throw Object.assign(new Error('bad'), { status: 400 }); });
    try { await assert.rejects(gemini.generateText({ prompt: 'p', json: true }), /bad/); assert.equal(s.calls.length, 1); } finally { s.restore(); }
  });
  test('a truncated reply is still refused, even in JSON mode', async () => {
    const s = stub(() => ({ candidates: [{ finishReason: 'MAX_TOKENS' }], text: '{"a":', usageMetadata: {} }));
    try { await assert.rejects(gemini.generateText({ prompt: 'p', json: true }), (e) => e.code === 'FINISH_MAX_TOKENS'); } finally { s.restore(); }
  });
});

describe('schemas', () => {
  test('the judge schema asks for every metric, the generic verdict, and repeats only when a repeat check is asked for', () => {
    const keys = Object.keys(CONTENT_METRICS);
    const plain = schemas.contentJudge(keys);
    assert.deepEqual(Object.keys(plain.properties.metrics.properties), keys);
    assert.deepEqual(plain.properties.metrics.required, keys);
    assert.deepEqual(plain.required, ['metrics', 'generic']);
    assert.equal(plain.properties.repeats, undefined);
    const withRepeats = schemas.contentJudge(keys, ['topic', 'hook']);
    assert.deepEqual(withRepeats.properties.repeats.items.properties.kind.enum, ['topic', 'hook']);
    assert.ok(withRepeats.required.includes('repeats'));
  });
  test('only basic JSON-schema keywords are used, so no provider refuses them', () => {
    const allowed = new Set(['type', 'properties', 'required', 'items', 'enum']);
    const walk = (node) => {
      if (Array.isArray(node)) return node.forEach(walk);
      if (!node || typeof node !== 'object') return;
      for (const [k, v] of Object.entries(node)) {
        // keys inside a "properties" map are field names, not keywords
        if (k === 'properties') Object.values(v).forEach(walk); else { assert.ok(allowed.has(k), `unexpected keyword ${k}`); walk(v); }
      }
    };
    [schemas.hooks, schemas.captions, schemas.hookRewrite, schemas.contentJudge(Object.keys(CONTENT_METRICS), ['topic'])].forEach(walk);
  });
});

// Every text-generation call either asks for enforced JSON or is on this short list of calls that return plain prose. A new generator that forgets to ask
// fails here, instead of quietly going back to fragile "please answer in JSON" parsing.
describe('every JSON generator asks for structured output', () => {
  const PLAIN_TEXT = new Set(['cmo.service.js', 'businessBrainQA.service.js']);
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
  const root = path.join(__dirname, '../../src/services');
  const skip = (f) => /[\\/](ai|tts|image)[\\/]/.test(f) || PLAIN_TEXT.has(path.basename(f));

  test('no call site is left without json or schema', () => {
    const missing = [];
    for (const file of walk(root).filter((f) => f.endsWith('.js') && !skip(f))) {
      const src = fs.readFileSync(file, 'utf8');
      for (const m of src.matchAll(/(?<![\w$])(?:\w+\.)?generateText\(\{/g)) {
        let depth = 0; let end = m.index + m[0].length - 1;
        for (; end < src.length; end += 1) { if (src[end] === '{') depth += 1; else if (src[end] === '}') { depth -= 1; if (depth === 0) break; } }
        if (!/\b(json|schema):/.test(src.slice(m.index, end + 1))) missing.push(`${path.relative(root, file)}:${src.slice(0, m.index).split('\n').length}`);
      }
    }
    assert.deepEqual(missing, []);
  });
});
