const Anthropic = require('@anthropic-ai/sdk');
const env = require('../../config/env');

const client = new Anthropic({ apiKey: env.ai.anthropicApiKey });

// generateText({ system, prompt, maxTokens }) -> string
// Every AI provider implements this same signature — see index.js for how
// the active one is selected. Adding OpenAI or another provider later means
// writing one new file with this same function, nothing else changes.
// Optional `images: [{ buffer, mimeType }]` are sent ahead of the prompt, for the models that can look at them.
const buildContent = (prompt, images) => (images && images.length
  ? [...images.map((i) => ({ type: 'image', source: { type: 'base64', media_type: i.mimeType || 'image/png', data: Buffer.from(i.buffer).toString('base64') } })), { type: 'text', text: prompt }]
  : prompt);

const generateText = async ({ system, prompt, maxTokens = 4096, images }) => {
  const message = await client.messages.create({
    model: env.ai.model,
    max_tokens: maxTokens,
    system,
    messages: [{ role: 'user', content: buildContent(prompt, images) }],
  });

  return message.content
    .filter((block) => block.type === 'text')
    .map((block) => block.text)
    .join('\n');
};

module.exports = { generateText, buildContent, capabilities: { vision: true } };
