const { GoogleGenAI } = require('@google/genai');
const env = require('../../config/env');

const client = new GoogleGenAI({ apiKey: env.ai.geminiApiKey });

// Same generateText({ system, prompt, maxTokens }) -> string signature as
// anthropic.provider.js. Every caller (websiteImport.service.js, and
// whatever AI feature comes next) is written against that signature, never
// against a specific provider — see index.js for the switch.
// Optional `images: [{ buffer, mimeType }]` are sent ahead of the prompt.
const buildContents = (prompt, images) => (images && images.length
  ? [{ role: 'user', parts: [...images.map((i) => ({ inlineData: { mimeType: i.mimeType || 'image/png', data: Buffer.from(i.buffer).toString('base64') } })), { text: prompt }] }]
  : prompt);

const generateText = async ({ system, prompt, maxTokens = 4096, images }, hooks = {}) => {
  const response = await client.models.generateContent({
    model: env.ai.model,
    contents: buildContents(prompt, images),
    config: {
      systemInstruction: system,
      maxOutputTokens: maxTokens,
    },
  });

  if (hooks.onUsage && response.usageMetadata) {
    const m = response.usageMetadata;
    // thinking tokens are billed as output
    hooks.onUsage({ inputTokens: m.promptTokenCount || 0, outputTokens: (m.candidatesTokenCount || 0) + (m.thoughtsTokenCount || 0), cachedTokens: m.cachedContentTokenCount || 0 });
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

module.exports = { generateText, buildContents, client, capabilities: { vision: true } };
