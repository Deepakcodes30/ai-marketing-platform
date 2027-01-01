const { fal } = require('@fal-ai/client');
const axios = require('axios');
const env = require('../config/env');
const { guardProviderCall } = require('../utils/aiLog.util');

// The library sends a request again by itself after a gateway error. For starting a video that is dangerous: a 502 or 504 can arrive although the job was accepted, and the repeat
// would start, and bill, a second video. So for the request that starts one, those answers are an ordinary failure. (Busy answers, 429 and 503, mean it was not accepted: those may
// be repeated, and so may asking how a job is doing.)
const once = async (url, init = {}) => {
  const response = await fetch(url, init);
  if (String(init.method || 'GET').toUpperCase() === 'POST' && [502, 504].includes(response.status)) throw new Error(`The video provider did not confirm the request (HTTP ${response.status}).`);
  return response;
};
fal.config({ credentials: env.fal.apiKey, fetch: once });

// The provider's client can be replaced (tests use a scripted fake; nothing else should).
let client = fal;
const setClient = (c) => { client = c || fal; };

// The provider did not answer in time, but a job that was already accepted may still finish (and be billed). The outcome is UNKNOWN - never treat it as a failure.
class UncertainOutcomeError extends Error {
  constructor(requestId) { super('The video provider did not answer in time; the video may still finish.'); this.name = 'UncertainOutcomeError'; this.uncertain = true; this.requestId = requestId || null; }
}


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
const download = async (videoUrl) => {
  const response = await axios.get(videoUrl, { responseType: 'arraybuffer', timeout: 120000 });
  return Buffer.from(response.data);
};

// onEnqueue(requestId) is called as soon as the provider has accepted the job, so the job can be found again if this process dies. The wait is bounded by our own
// timeout (the provider client has none); when it fires the job is NOT cancelled and its outcome is unknown (UncertainOutcomeError).
const generateReelClip = async ({ prompt, style, imageUrl }, { onEnqueue, timeoutMs = env.fal.waitTimeoutMs } = {}) => {
  if (!env.fal.apiKey) {
    throw new Error('Video generation is not configured - FAL_KEY is missing.');
  }
  const styledPrompt = `${STYLE_PROMPT_FRAMING[style] || STYLE_PROMPT_FRAMING.cinematic} ${prompt}`;

  let requestId = null;
  let enqueued = Promise.resolve();
  const result = await guardProviderCall({ kind: 'video', provider: 'fal', model: env.fal.videoModel, promptChars: styledPrompt.length }, async (report) => {
    let timer;
    const run = client.subscribe(env.fal.videoModel, {
      input: {
        prompt: styledPrompt,
        image_url: imageUrl,
        // Explicit, not the model's default "auto" (which keeps the INPUT PHOTO's aspect ratio): every target platform here needs portrait.
        aspect_ratio: '9:16',
        // Real ambient audio rather than silence; the voiceover step ducks it under any narration.
        generate_audio: true,
      },
      onEnqueue: (id) => { requestId = id; if (onEnqueue) enqueued = Promise.resolve(onEnqueue(id)).catch(() => {}); },
    });
    run.catch(() => {}); // if we stop waiting, a late failure must not become an unhandled rejection
    const limit = new Promise((_, reject) => { timer = setTimeout(() => reject(new UncertainOutcomeError(requestId)), timeoutMs); if (timer.unref) timer.unref(); });
    try {
      const r = await Promise.race([run, limit]);
      report({ videos: 1 });
      return r;
    } finally { clearTimeout(timer); await enqueued; } // the job's id is saved before this call returns or throws
  });

  const videoUrl = result?.data?.video?.url;
  if (!videoUrl) {
    throw new Error('Video generation completed but returned no video URL.');
  }
  return download(videoUrl);
};

// What happened to a job we started earlier? { state: 'running' | 'completed' | 'failed' | 'unknown', buffer? }
// 'unknown' means the provider could not be asked (network error, expired request): it is retried later, never assumed to have failed or succeeded.
const fetchReelResult = async (requestId) => {
  let status;
  try {
    status = await client.queue.status(env.fal.videoModel, { requestId });
  } catch (err) { return { state: 'unknown' }; }
  const st = String(status && status.status || '').toUpperCase();
  if (st === 'IN_QUEUE' || st === 'IN_PROGRESS') return { state: 'running' };
  if (st !== 'COMPLETED') return { state: 'unknown' };
  let result;
  try {
    result = await client.queue.result(env.fal.videoModel, { requestId });
  } catch (err) {
    // the provider answered, and the answer is an error for this job: it produced nothing (fal reports a failed job here)
    return err && err.status >= 400 && err.status < 500 ? { state: 'failed' } : { state: 'unknown' };
  }
  const videoUrl = result?.data?.video?.url;
  if (!videoUrl) return { state: 'failed' };
  try { return { state: 'completed', buffer: await download(videoUrl) }; } catch (err) { return { state: 'unknown' }; }
};

module.exports = { generateReelClip, fetchReelResult, setClient, UncertainOutcomeError, once };
