const { GoogleGenAI } = require('@google/genai');
const env = require('../../config/env');

const client = new GoogleGenAI({ apiKey: env.ai.geminiApiKey });

// Same generateText({ system, prompt, maxTokens }) -> string signature as
// anthropic.provider.js. Every caller (websiteImport.service.js, and
// whatever AI feature comes next) is written against that signature, never
// against a specific provider — see index.js for the switch.
// Optional `images: [{ buffer, mimeType }]` are sent ahead of the prompt. Optional `json: true` / `schema: {...}` ask for enforced JSON output (see buildConfig);
// `thinking` sets the thinking depth for this one call.
const buildContents = (prompt, images) => (images && images.length
  ? [{ role: 'user', parts: [...images.map((i) => ({ inlineData: { mimeType: i.mimeType || 'image/png', data: Buffer.from(i.buffer).toString('base64') } })), { text: prompt }] }]
  : prompt);

// Thinking. Gemini 3.x and 2.5 models "think" before answering, and those thinking tokens are counted against maxOutputTokens (and billed as output). Left
// alone, a call with a small maxTokens (a 300-token hook rewrite, an 1800-token judge) can spend its whole budget thinking and stop with MAX_TOKENS before
// writing a word - which the checks below correctly refuse, but which then silently disables the quality judge and improvement loop. So the thinking depth is set
// explicitly (GEMINI_THINKING_LEVEL, default "low"; a caller can pass `thinking` for one call) and the output budget gets room for the thinking on top of the
// caller's maxTokens, which keeps meaning "how long the answer may be".
const LEVELS = ['minimal', 'low', 'medium', 'high'];
const THINKING_HEADROOM = { minimal: 0, low: 1500, medium: 3000, high: 6000 }; // extra output tokens allowed for thinking, on top of the answer
const BUDGET_2_5 = { minimal: 0, low: 1024, medium: 4096, high: 8192 };       // Gemini 2.5 takes a token budget instead of a named level

const resolveLevel = (requested, fallback) => (LEVELS.includes(requested) ? requested : (LEVELS.includes(fallback) ? fallback : 'low'));

// Pure (no network), so it can be tested: the generateContent config for a model, answer budget and thinking level.
const buildConfig = ({ model, system, maxTokens, thinking, defaultLevel, json, schema }) => {
  const name = String(model || '');
  const level = resolveLevel(thinking, defaultLevel);
  const config = { systemInstruction: system, maxOutputTokens: maxTokens };
  // Enforced output: `json` makes the reply valid JSON (no fences, no prose); `schema` also holds it to a shape (and implies json).
  if (schema) { config.responseMimeType = 'application/json'; config.responseJsonSchema = schema; } else if (json) config.responseMimeType = 'application/json';
  if (/^gemini-3/.test(name)) {
    // 3 Pro cannot switch thinking down to "minimal"; "low" is its floor.
    const effective = /gemini-3(\.\d+)?-pro/.test(name) && level === 'minimal' ? 'low' : level;
    config.thinkingConfig = { thinkingLevel: effective };
    config.maxOutputTokens = maxTokens + THINKING_HEADROOM[effective];
  } else if (/^gemini-2\.5/.test(name)) {
    // 2.5 Pro cannot turn thinking off; its smallest budget is 128.
    const budget = /2\.5-pro/.test(name) ? Math.max(128, BUDGET_2_5[level]) : BUDGET_2_5[level];
    config.thinkingConfig = { thinkingBudget: budget };
    config.maxOutputTokens = maxTokens + budget;
  }
  return config;
};

let warnedSchema = false;

const generateText = async ({ system, prompt, maxTokens = 4096, images, thinking, json, schema }, hooks = {}) => {
  const call = (withSchema) => client.models.generateContent({
    model: env.ai.model,
    contents: buildContents(prompt, images),
    config: buildConfig({ model: env.ai.model, system, maxTokens, thinking, defaultLevel: env.ai.geminiThinking, json: json || Boolean(schema), schema: withSchema ? schema : undefined }),
  });

  let response;
  try {
    response = await call(true);
  } catch (err) {
    // A schema the API refuses (status 400) must not take a feature down: ask again for plain JSON, which the prompt's own description of the shape covers.
    const status = Number(err && (err.status || err.code));
    if (!schema || status !== 400) throw err;
    if (!warnedSchema) { warnedSchema = true; console.warn('[ai] Gemini rejected a response schema; falling back to JSON mode without it.'); }
    response = await call(false);
  }

  if (hooks.onUsage && response.usageMetadata) {
    const m = response.usageMetadata;
    // thinking tokens are billed as output
    hooks.onUsage({ inputTokens: m.promptTokenCount || 0, outputTokens: (m.candidatesTokenCount || 0) + (m.thoughtsTokenCount || 0), cachedTokens: m.cachedContentTokenCount || 0, ...(response.modelVersion ? { servedModel: response.modelVersion } : {}) });
  }

  const candidate = response.candidates?.[0];
  const finishReason = candidate?.finishReason;

  // STOP is the only genuinely successful outcome. Anything else means
  // the response is not what it appears to be - MAX_TOKENS means it was
  // cut short and is likely invalid JSON; SAFETY/RECITATION/etc mean the
  // model refused or was blocked, sometimes still returning partial
  // text that looks superficially plausible. Silently accepting any of
  // these as if generation succeeded is exactly what let a truncated,
  // unparseable response pass through undetected.
  if (finishReason && finishReason !== 'STOP') {
    const incomplete = new Error(`Gemini generation did not complete normally (finishReason: ${finishReason}) - the response is likely incomplete or was blocked, not a genuine result.`);
    incomplete.aiSafeMessage = true; // written here, contains no model output
    incomplete.code = `FINISH_${String(finishReason).toUpperCase()}`;
    throw incomplete;
  }

  return response.text || '';
};

module.exports = { generateText, buildContents, buildConfig, client, capabilities: { vision: true } };
