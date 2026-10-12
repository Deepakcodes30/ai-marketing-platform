const { fal } = require('@fal-ai/client');
const axios = require('axios');
const env = require('../config/env');
const { guardProviderCall } = require('../utils/aiLog.util');

fal.config({ credentials: env.fal.apiKey });

const STYLE_PROMPT_FRAMING = {
  ugc: 'Authentic, handheld smartphone-style footage, natural available light, slightly imperfect framing, like a real customer casually showing off the product at home - not a polished ad.',
  cinematic: 'Professional cinematic camera movement (slow push-in or smooth pan), dramatic lighting, shallow depth of field, high-production commercial feel.',
  voiceover: 'Clean, well-lit product-focused shot with smooth, deliberate camera movement - the kind of visual that pairs naturally with a spoken voiceover over it.',
};

// Real, current pricing note kept close to the call site since it's the
// detail most likely to go stale: Seedance Fast via fal.ai runs roughly
// $0.02-$0.09/sec as of this build - meaningfully cheaper than Google's
// Veo for equivalent short-form output, which is why this is the default
// rather than the same Gemini key already used for images/text.
const generateReelClip = async ({ prompt, style, imageUrl }) => {
  if (!env.fal.apiKey) {
    throw new Error('Video generation is not configured - FAL_KEY is missing.');
  }
  const styledPrompt = `${STYLE_PROMPT_FRAMING[style] || STYLE_PROMPT_FRAMING.cinematic} ${prompt}`;

  const result = await guardProviderCall({ kind: 'video', provider: 'fal', model: env.fal.videoModel, promptChars: styledPrompt.length }, async (report) => { const r = await fal.subscribe(env.fal.videoModel, {
    input: {
      prompt: styledPrompt,
      image_url: imageUrl,
      // Explicit, not left as the model's own default. The default
      // "auto" for image-to-video preserves the INPUT PHOTO's own aspect
      // ratio - a real product photo is typically square or landscape,
      // not the portrait format every target platform here (Reels,
      // TikTok, Shorts) actually requires. Left unset, this would have
      // silently produced the wrong orientation for every generated reel.
      aspect_ratio: '9:16',
      // Real generated ambient audio, not silence - the existing
      // voiceover-muxing step already ducks this to 20% under any
      // subsequently-added narration, so enabling it here only adds
      // genuine ambient sound for the ugc/cinematic styles rather than
      // conflicting with voiceover's own narration track.
      generate_audio: true,
    },
  }); report({ videos: 1 }); return r; });

  const videoUrl = result?.data?.video?.url;
  if (!videoUrl) {
    throw new Error('Video generation completed but returned no video URL.');
  }

  const response = await axios.get(videoUrl, { responseType: 'arraybuffer', timeout: 120000 });
  return Buffer.from(response.data);
};

module.exports = { generateReelClip };
