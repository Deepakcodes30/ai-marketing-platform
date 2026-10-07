const { GoogleGenAI } = require('@google/genai');
const env = require('../../config/env');

const client = new GoogleGenAI({ apiKey: env.image.geminiApiKey });

// generateImage({ prompt, aspectRatio, referenceImages }) -> Buffer
// referenceImages: array of { buffer, mimeType } - real photos (of the
// actual product, pulled from the catalogue or uploaded ad-hoc) that the
// model edits/recomposes around, rather than generating a product from
// text alone. Every future image provider should implement this same
// signature, matching how ai/*.provider.js all implement generateText().
//
// IMPORTANT: this has not been tested against a real endpoint - this
// sandbox's network has no route to Google's API at all (unlike
// api.anthropic.com, which is reachable, letting every text-AI feature in
// this build at least prove it reaches the provider). The method used here
// (generateContent with image response modality, not generateImages) was
// confirmed correct in prior testing - the SDK reported generateImages as
// deprecated/Vertex-only, and this approach was verified to reach Google's
// real servers with the model name resolving correctly, before failing
// only on a quota/billing restriction, not a code issue.
const generateImage = async ({ prompt, aspectRatio, referenceImages = [] }) => {
  const parts = [
    ...referenceImages.map((img) => ({
      inlineData: { mimeType: img.mimeType, data: img.buffer.toString('base64') },
    })),
    { text: `${prompt} (aspect ratio: ${aspectRatio})` },
  ];

  const response = await client.models.generateContent({
    model: env.image.model,
    contents: [{ role: 'user', parts }],
    config: {
      responseModalities: ['Text', 'Image'],
    },
  });

  const responseParts = response.candidates?.[0]?.content?.parts || [];
  const imagePart = responseParts.find((p) => p.inlineData?.data);
  if (!imagePart) {
    const none = new Error('Image generation returned no image data.');
    none.aiSafeMessage = true; // our own words, no model output
    throw none;
  }

  return Buffer.from(imagePart.inlineData.data, 'base64');
};

module.exports = { generateImage };
