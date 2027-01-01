const rateLimit = require('express-rate-limit');
const env = require('../config/env');
const MySqlRateLimitStore = require('./mysqlRateLimitStore');
const { keyByIp, keyByUserOrIp } = require('../utils/clientKey.util');

// Closes security audit #19. Every limiter used to keep its counters in
// this one process's memory, so they reset on every restart and - the
// real problem - multiplied by the number of app instances: ten
// instances behind a load balancer meant ten times the intended ceiling.
// Counters now live in the shared database instead. (express-rate-limit
// stores are pluggable, so moving to Redis later, if it's ever added, is
// a one-line change to this factory.)
//
// One store instance per limiter, with its own prefix: the library
// refuses to share a store between limiters, and separate prefixes keep
// limiters with different windows and ceilings from sharing a counter.
const makeStore = (prefix) => (env.rateLimitStore === 'mysql' ? new MySqlRateLimitStore({ prefix }) : undefined);

// Identity: login/signup have no user yet, so they're limited per network.
// The AI/video limiters sit behind authenticate and guard real spend, so
// they're limited per USER - not per IP (a person on several devices or a
// VPN would get several allowances, and a whole office behind one NAT
// would share one), and deliberately not per organization from the URL:
// that value is attacker-supplied and only checked AFTER rate limiting,
// so keying on it would let anyone burn another organization's allowance.

const authRateLimiter = rateLimit({
  store: makeStore('auth'),
  keyGenerator: keyByIp,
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
  store: makeStore('ai'),
  keyGenerator: keyByUserOrIp,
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
  store: makeStore('video'),
  keyGenerator: keyByUserOrIp,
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
  store: makeStore('batch'),
  keyGenerator: keyByUserOrIp,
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

// Buying: starting a checkout creates an order at the payment provider, so it is limited per person. The provider's webhook is limited per network at a ceiling far
// above any real burst (it is signed; this only stops a flood of unsigned requests from costing work).
// Social posts and calendar entries accept real file uploads (images, video)
// that the server holds in memory while it checks them. Per user, not per IP,
// for the same reason as the AI limiters. Generous enough for scheduling a
// busy week of posts, tight enough that one account cannot hammer the server.
const uploadRateLimiter = rateLimit({
  store: makeStore('upload'),
  keyGenerator: keyByUserOrIp,
  windowMs: 15 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    data: null,
    error: { code: 'RATE_LIMITED', message: 'Too many uploads in a short time. Please wait a few minutes and try again.' },
    meta: null,
  },
});

const billingRateLimiter = rateLimit({
  store: makeStore('billing'), keyGenerator: keyByUserOrIp, windowMs: 60 * 1000, max: 30, standardHeaders: true, legacyHeaders: false,
  message: { success: false, data: null, error: { code: 'RATE_LIMITED', message: 'Too many requests. Please wait a moment and try again.' }, meta: null },
});
const webhookRateLimiter = rateLimit({
  store: makeStore('billing-webhook'), keyGenerator: keyByIp, windowMs: 60 * 1000, max: 600, standardHeaders: true, legacyHeaders: false,
  message: { success: false, data: null, error: { code: 'RATE_LIMITED', message: 'Too many requests.' }, meta: null },
});

// Admin panel: guessing a password or a code is limited per person (successful requests do not count).
const adminPasswordRateLimiter = rateLimit({
  store: makeStore('admin-password'), keyGenerator: keyByUserOrIp, windowMs: 15 * 60 * 1000, max: 10, skipSuccessfulRequests: true, standardHeaders: true, legacyHeaders: false,
  message: { success: false, data: null, error: { code: 'RATE_LIMITED', message: 'Too many attempts. Please try again in a few minutes.' }, meta: null },
});
const adminLinkRateLimiter = rateLimit({
  store: makeStore('admin-link'), keyGenerator: keyByIp, windowMs: 15 * 60 * 1000, max: 30, standardHeaders: true, legacyHeaders: false,
  message: { success: false, data: null, error: { code: 'RATE_LIMITED', message: 'Too many attempts. Please try again later.' }, meta: null },
});

module.exports = { adminPasswordRateLimiter, adminLinkRateLimiter, authRateLimiter, aiRateLimiter, uploadRateLimiter, videoRateLimiter, batchGenerationRateLimiter, billingRateLimiter, webhookRateLimiter };
