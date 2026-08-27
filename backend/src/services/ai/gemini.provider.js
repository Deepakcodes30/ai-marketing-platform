const { GoogleGenAI } = require('@google/genai');
const env = require('../../config/env');

const client = new GoogleGenAI({ apiKey: env.ai.geminiApiKey });

// Same generateText({ system, prompt, maxTokens }) -> string signature as
// anthropic.provider.js. Every caller (websiteImport.service.js, and
// whatever AI feature comes next) is written against that signature, never
// against a specific provider — see index.js for the switch.
const generateText = async ({ system, prompt, maxTokens = 4096 }) => {
  const response = await client.models.generateContent({
    model: env.ai.model,
    contents: prompt,
    config: {
      systemInstruction: system,
      maxOutputTokens: maxTokens,
    },
  });

  return response.text || '';
};

module.exports = { generateText };
