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
// What this provider can honour. `exactAspectRatios` are the values the SDK's imageConfig accepts. `nativeLongEdge` is the size to PLAN for, not a promise:
// gemini-2.5-flash-image returns roughly 1K images by default, which is why anything cut from a generated picture is treated as a soft background.
const capabilities = {
  exactAspectRatios: ['1:1', '2:3', '3:2', '3:4', '4:3', '9:16', '16:9', '21:9'],
  nativeLongEdge: 1024,
};

// The request for one generation. Pure, so it can be tested without the network.
// By default the aspect ratio is only a hint inside the prompt (how every existing caller has always worked). With `exactAspect`, it is also sent as the
// model's own imageConfig, which is what the carousel's master picture needs, because it is cut into a grid and the grid has to match.
const buildRequest = ({ prompt, aspectRatio, referenceImages = [], exactAspect = false }) => {
  const parts = [
    ...referenceImages.flatMap((img) => [
      ...(img.label ? [{ text: img.label }] : []), // the role travels right next to its picture
      { inlineData: { mimeType: img.mimeType, data: img.buffer.toString('base64') } },
    ]),
    { text: `${prompt} (aspect ratio: ${aspectRatio})` },
  ];
  const config = { responseModalities: ['Text', 'Image'] };
  if (exactAspect && capabilities.exactAspectRatios.includes(aspectRatio)) config.imageConfig = { aspectRatio };
  return { model: env.image.model, contents: [{ role: 'user', parts }], config };
};

const generateImage = async (options, hooks = {}) => {
  const response = await client.models.generateContent(buildRequest(options));
  if (hooks.onUsage && response.usageMetadata) {
    const m = response.usageMetadata;
    hooks.onUsage({ inputTokens: m.promptTokenCount || 0, outputTokens: (m.candidatesTokenCount || 0) + (m.thoughtsTokenCount || 0), ...(response.modelVersion ? { servedModel: response.modelVersion } : {}) });
  }

  const responseParts = response.candidates?.[0]?.content?.parts || [];
  const imagePart = responseParts.find((p) => p.inlineData?.data);
  if (!imagePart) {
    const none = new Error('Image generation returned no image data.');
    none.aiSafeMessage = true; // our own words, no model output
    throw none;
  }

  if (hooks.onUsage) hooks.onUsage({ images: 1 });
  return Buffer.from(imagePart.inlineData.data, 'base64');
};

module.exports = { generateImage, buildRequest, client, capabilities };
