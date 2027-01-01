const Anthropic = require('@anthropic-ai/sdk');
const env = require('../../config/env');

// maxRetries: the library would otherwise send a failed or slow request up to three times by itself, unseen by our metering. One call here is one request; the app's own
// retries are metered one by one.
const client = new Anthropic({ apiKey: env.ai.anthropicApiKey, maxRetries: 0 });

// generateText({ system, prompt, maxTokens }) -> string
// Every AI provider implements this same signature — see index.js for how
// the active one is selected. Adding OpenAI or another provider later means
// writing one new file with this same function, nothing else changes.
// Optional `images: [{ buffer, mimeType }]` are sent ahead of the prompt, for the models that can look at them.
const buildContent = (prompt, images) => (images && images.length
  ? [...images.map((i) => ({ type: 'image', source: { type: 'base64', media_type: i.mimeType || 'image/png', data: Buffer.from(i.buffer).toString('base64') } })), { type: 'text', text: prompt }]
  : prompt);

const generateText = async ({ system, prompt, maxTokens = 4096, images }, hooks = {}) => {
  const message = await client.messages.create({
    model: env.ai.model,
    max_tokens: maxTokens,
    system,
    messages: [{ role: 'user', content: buildContent(prompt, images) }],
  });

  if (hooks.onUsage && message.usage) {
    const u = message.usage;
    const cached = (u.cache_read_input_tokens || 0);
    // input_tokens excludes cache reads/writes; the meter wants the total fed in, with the cheaper cached part named
    hooks.onUsage({ inputTokens: (u.input_tokens || 0) + cached + (u.cache_creation_input_tokens || 0), outputTokens: u.output_tokens || 0, cachedTokens: cached, ...(message.model ? { servedModel: message.model } : {}) });
  }

  return message.content
    .filter((block) => block.type === 'text')
    .map((block) => block.text)
    .join('\n');
};

module.exports = { generateText, buildContent, client, capabilities: { vision: true } };
