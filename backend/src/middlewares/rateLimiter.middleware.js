const rateLimit = require('express-rate-limit');

const authRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    data: null,
    error: { code: 'RATE_LIMITED', message: 'Too many attempts. Please try again later.' },
    meta: null,
  },
});

// Stricter than auth — each of these calls costs real money (AI + scraping),
// unlike a login attempt, so the ceiling is intentionally low.
const aiRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    data: null,
    error: { code: 'RATE_LIMITED', message: 'Too many AI requests. Please try again in a few minutes.' },
    meta: null,
  },
});

// Stricter still than the general AI limiter - real AI video generation
// (via fal.ai) costs roughly $0.20-$0.70 per call, an order of magnitude
// more than the text/image calls the general aiRateLimiter was sized
// for. Applied specifically to endpoints that can trigger a real video
// generation, not the batch-generation endpoint itself (a single batch
// request legitimately producing several videos internally shouldn't be
// blocked - the real risk is repeated separate calls to regenerate or
// switch a single item to video, each a genuinely new charge).
const videoRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    data: null,
    error: { code: 'RATE_LIMITED', message: 'Too many video generation requests. Real video generation costs add up quickly - please wait a few minutes before trying again.' },
    meta: null,
  },
});

// Even stricter than videoRateLimiter, and for a different reason: this
// isn't one video per call like the per-item endpoints below, it's one
// call that can internally trigger as many videos as the batch's day
// count allows (up to MAX_COUNT). The per-item limiter's ceiling would
// still allow a costly scenario here - several full batches, each
// producing several real videos, well within one rate-limit window.
const batchGenerationRateLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    data: null,
    error: { code: 'RATE_LIMITED', message: 'Too many content batch generations. Each batch can include several real video generations - please wait before generating another.' },
    meta: null,
  },
});

module.exports = { authRateLimiter, aiRateLimiter, videoRateLimiter, batchGenerationRateLimiter };
