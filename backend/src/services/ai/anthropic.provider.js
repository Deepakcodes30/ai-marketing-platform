const Anthropic = require('@anthropic-ai/sdk');
const env = require('../../config/env');

const client = new Anthropic({ apiKey: env.ai.anthropicApiKey });

// generateText({ system, prompt, maxTokens }) -> string
// Every AI provider implements this same signature — see index.js for how
// the active one is selected. Adding OpenAI or another provider later means
// writing one new file with this same function, nothing else changes.
const generateText = async ({ system, prompt, maxTokens = 4096 }) => {
  const message = await client.messages.create({
    model: env.ai.model,
    max_tokens: maxTokens,
    system,
    messages: [{ role: 'user', content: prompt }],
  });

  return message.content
    .filter((block) => block.type === 'text')
    .map((block) => block.text)
    .join('\n');
};

module.exports = { generateText };
