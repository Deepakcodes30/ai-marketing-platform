require('dotenv').config();

// How many reverse proxies sit between the internet and this app. This
// decides what req.ip means, and therefore who rate limiting thinks a
// client is: with 0 (default, app directly exposed) it's the socket
// address; with N it's the address the Nth trusted proxy saw, and
// anything a client puts in X-Forwarded-For beyond that is ignored.
// Deliberately rejects "true": that trusts EVERY hop, so any client could
// send a forged X-Forwarded-For and pick their own rate-limit identity.
// Also accepts a subnet list (e.g. "loopback, 10.0.0.0/8") for setups
// where the proxy's address is known instead.
// The Google Ads API version, validated at startup. Google's REST endpoint is
// versioned by MAJOR version only (https://googleads.googleapis.com/v25/...);
// minor releases (v25.1, v25.2) are NOT separate endpoints - Google updates the
// major-version endpoint automatically, so "v25" already serves v25.2's features.
// A value like "v25.2" or "v25_2" would build a URL Google doesn't have and break
// every Google call, so it is refused here with an explanation rather than
// discovered as a wall of 404s.
const parseGoogleAdsApiVersion = (raw) => {
  const value = String(raw || 'v25').trim().toLowerCase();
  if (/^v\d+$/.test(value)) return value;
  throw new Error(
    `GOOGLE_ADS_API_VERSION must be a major version like "v25" (got "${raw}"). Minor versions such as v25.2 are not separate endpoints - ` +
      'Google updates the major-version endpoint automatically, so "v25" already serves v25.2. Set it to the major version only.'
  );
};

const parseTrustProxy = (raw) => {
  if (raw === undefined || raw === '' || raw === 'false' || raw === '0') return false;
  if (/^\d+$/.test(raw)) return Number(raw);
  if (raw === 'true') {
    throw new Error(
      'TRUST_PROXY=true trusts every hop, letting any client forge its own IP via X-Forwarded-For and dodge rate limits. Set it to the number of proxies in front of the app (e.g. 1), or a subnet list.'
    );
  }
  return raw;
};

module.exports = {
  trustProxy: parseTrustProxy(process.env.TRUST_PROXY),
  // Whether THIS process runs the background jobs (auto-publishing, syncs, optimization, reports). Default true, so a single server works unchanged. With several API
  // instances, set false on them and run src/worker.js - or leave it true everywhere: the jobs are lease-guarded and will not duplicate.
  runSchedulers: process.env.RUN_SCHEDULERS !== 'false',
  // "mysql" (default) shares rate-limit counters across every instance of
  // the app and survives restarts, using the database already in place;
  // "memory" is per-process and only sensible for local development.
  rateLimitStore: process.env.RATE_LIMIT_STORE === 'memory' ? 'memory' : 'mysql',

  // Limits for the ffmpeg/ffprobe subprocesses (see mediaSandbox.service).
  // Everything is optional; the defaults are deliberately conservative.
  media: {
    // "auto" enables every protection the host supports and reports what
    // it found at startup; "off" disables the OS-level ones (resource
    // limits, network isolation) - for debugging only.
    sandbox: process.env.MEDIA_SANDBOX === 'off' ? 'off' : 'auto',
    timeoutMs: Number(process.env.FFMPEG_TIMEOUT_MS) || 5 * 60 * 1000,
    maxConcurrent: Number(process.env.FFMPEG_MAX_CONCURRENT) || undefined, // default: min(2, CPU cores)
    maxQueue: Number(process.env.FFMPEG_MAX_QUEUE) || 20,
    maxMemoryMb: Number(process.env.FFMPEG_MAX_MEMORY_MB) || 8192,
    maxOutputMb: Number(process.env.FFMPEG_MAX_OUTPUT_MB) || 2048,
    maxAudioUploadMb: Number(process.env.MAX_AUDIO_UPLOAD_MB) || 15,
    maxAudioSeconds: Number(process.env.MAX_AUDIO_SECONDS) || 10 * 60,
    // Limits for uploaded social-media videos, checked with ffprobe (see videoValidation.service).
    maxVideoUploadMb: Number(process.env.MAX_VIDEO_UPLOAD_MB) || 100,
    maxVideoSeconds: Number(process.env.MAX_VIDEO_SECONDS) || 15 * 60,
    maxVideoWidth: Number(process.env.MAX_VIDEO_WIDTH) || 4096,
    maxVideoHeight: Number(process.env.MAX_VIDEO_HEIGHT) || 4096,
    maxVideoPixels: Number(process.env.MAX_VIDEO_PIXELS) || 4096 * 2304, // roughly 4K UHD
    maxVideoFps: Number(process.env.MAX_VIDEO_FPS) || 60,
  },
  nodeEnv: process.env.NODE_ENV || 'development',
  port: process.env.PORT || 5050,
  appUrl: process.env.APP_URL || 'http://localhost:5050',
  clientUrl: process.env.CLIENT_URL || 'http://localhost:3000',
  // Optional page renderer for shops that build their pages with JavaScript (the product importer cannot read those from plain HTML). A Browserless-style
  // endpoint that answers POST {url} with the rendered HTML, e.g. https://chrome.example.com/content?token=... Empty = off, and nothing is spent.
  pageRenderUrl: (process.env.PAGE_RENDER_URL || '').trim(),
  // The plan a newly created business starts on (by name, e.g. "Pro"). Empty = no plan, which denies every plan-gated feature until someone assigns one.
  defaultPlanName: (process.env.DEFAULT_PLAN_NAME || '').trim(),

  db: {
    host: process.env.DB_HOST,
    port: process.env.DB_PORT,
    name: process.env.DB_NAME,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
  },

  jwt: {
    accessSecret: process.env.JWT_ACCESS_SECRET,
    refreshSecret: process.env.JWT_REFRESH_SECRET,
    accessExpiry: process.env.JWT_ACCESS_EXPIRY || '15m',
    refreshExpiry: process.env.JWT_REFRESH_EXPIRY || '30d',
  },

  email: {
    provider: process.env.EMAIL_PROVIDER || 'console',
    from: process.env.EMAIL_FROM || 'no-reply@example.com',
    smtp: {
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT) || 587,
      secure: process.env.SMTP_SECURE === 'true', // true for port 465; false uses STARTTLS on 587
      user: process.env.SMTP_USER,
      password: process.env.SMTP_PASSWORD,
    },
    resendApiKey: process.env.RESEND_API_KEY,
  },

  tokens: {
    resetPasswordExpiryMin: Number(process.env.RESET_PASSWORD_TOKEN_EXPIRY_MIN || 30),
    emailVerificationExpiryHours: Number(process.env.EMAIL_VERIFICATION_TOKEN_EXPIRY_HOURS || 24),
    invitationExpiryDays: Number(process.env.INVITATION_EXPIRY_DAYS || 7),
  },

  storage: {
    provider: process.env.STORAGE_PROVIDER || 'local',
    cloudinary: {
      cloudName: process.env.CLOUDINARY_CLOUD_NAME,
      apiKey: process.env.CLOUDINARY_API_KEY,
      apiSecret: process.env.CLOUDINARY_API_SECRET,
    },
  },

  // The Content Quality Judge: scores generated content and pictures, and sends weak ones back for improvement. `maxImproveRounds` is how many times a
  // draft may be improved after its first generation (0 judges and records only). QUALITY_JUDGE=false turns the whole thing off.
  quality: {
    enabled: process.env.QUALITY_JUDGE !== 'false',
    // anti-generic checks inside the content judge (stock phrases, generic CTAs, unsupported statistics, repetition). ANTI_GENERIC=false turns them off.
    antiGeneric: process.env.ANTI_GENERIC !== 'false',
    maxImproveRounds: Math.min(3, Math.max(0, Number.isFinite(parseInt(process.env.QUALITY_MAX_IMPROVE_ROUNDS, 10)) ? parseInt(process.env.QUALITY_MAX_IMPROVE_ROUNDS, 10) : 2)),
  },

  // Content Memory: recent content shown to the generators so they do not repeat it. CONTENT_MEMORY=false turns it off. `scan` is how many recent calendar entries are
  // analysed for overused patterns, `recentShown` how many are listed in the prompt.
  // Content DNA: what the brand's own published posts show worked, fed back into generation. CONTENT_DNA=false switches the steering off (measuring and learning continue).
  contentDna: {
    enabled: process.env.CONTENT_DNA !== 'false',
    // every Nth piece in a batch is an exploration slot: it deliberately steps OUTSIDE the learned pattern, so the brand keeps finding out what else could work
    exploreEvery: Math.min(10, Math.max(2, Number.isFinite(parseInt(process.env.CONTENT_DNA_EXPLORE_EVERY, 10)) ? parseInt(process.env.CONTENT_DNA_EXPLORE_EVERY, 10) : 4)),
    // a vision model looks at each published picture once and says what is ACTUALLY in it; each look is a paid model call, so a run reads at most this many (0-100)
    vision: process.env.CONTENT_DNA_VISION !== 'false',
    visionPerRun: Math.min(100, Math.max(0, Number.isFinite(parseInt(process.env.CONTENT_DNA_VISION_MAX, 10)) ? parseInt(process.env.CONTENT_DNA_VISION_MAX, 10) : 30)),
  },
  contentMemory: {
    enabled: process.env.CONTENT_MEMORY !== 'false',
    scan: 40,
    // a model's read for repetition the word rules cannot see (same point in other words). CONTENT_MEMORY_SEMANTIC=false skips it.
    semantic: process.env.CONTENT_MEMORY_SEMANTIC !== 'false',
    recentShown: Math.min(30, Math.max(3, Number.isFinite(parseInt(process.env.CONTENT_MEMORY_SHOWN, 10)) ? parseInt(process.env.CONTENT_MEMORY_SHOWN, 10) : 12)),
  },

  // Social posts built through the brief pipeline: a vision model looks at each picture (set to 'false' to skip it; a review that cannot run never blocks a post).
  socialPost: {
    visionReview: process.env.SOCIAL_POST_VISION_REVIEW !== 'false',
  },

  ai: {
    provider: process.env.AI_PROVIDER || 'anthropic',
    model: process.env.AI_MODEL || 'claude-sonnet-5',
    anthropicApiKey: process.env.ANTHROPIC_API_KEY,
    geminiApiKey: process.env.GEMINI_API_KEY,
    // How hard Gemini thinks before answering: minimal | low | medium | high (see services/ai/gemini.provider.js). Higher is slower and costs more output tokens.
    geminiThinking: ['minimal', 'low', 'medium', 'high'].includes(process.env.GEMINI_THINKING_LEVEL) ? process.env.GEMINI_THINKING_LEVEL : 'low',
    // Raw AI responses are NEVER logged. When this is true, a response that fails to parse is kept in an encrypted table that expires on its own (see
    // services/aiDebugCapture.service.js). Off unless you set it explicitly; meant for a short debugging session, not to be left on.
    debugCapture: process.env.AI_DEBUG_CAPTURE === 'true',
    debugCaptureTtlHours: Number(process.env.AI_DEBUG_CAPTURE_TTL_HOURS) || 24,
    debugCaptureMaxChars: Number(process.env.AI_DEBUG_CAPTURE_MAX_CHARS) || 64 * 1024,
  },

  // Measurement of what paid provider calls (AI text, images, video) use, per business and per action. Records numbers only - never prompts or outputs - and never
  // charges anyone. AI_METERING=false switches it off. AI_RATE_CARD_PATH points at a JSON file of provider prices that replaces config/aiRateCard.json.
  metering: {
    enabled: process.env.AI_METERING !== 'false',
    rateCardPath: process.env.AI_RATE_CARD_PATH || null,
  },

  // Credits. BILLING_DEFAULT_MODE is what a business with no billing settings gets: off (nothing happens), shadow (priced and measured, never charged) or enforce (credits are spent
  // and an empty balance blocks the action). It can be overridden per business with scripts/billing-admin.js. Launch safely: off -> shadow -> enforce, one business at a time.
  // Admin Phase 2: compare the new versioned pricing with what is charged, without changing any charge
  pricing: {
    shadow: process.env.PRICING_SHADOW === 'true',
    // A paid term keeps the credits, limits and features it was bought with, even when the plan changes. "off" turns that back to reading the live plan.
    termProtection: process.env.PRICING_TERM_PROTECTION !== 'off',
  },

  billing: {
    defaultMode: ['off', 'shadow', 'enforce'].includes(process.env.BILLING_DEFAULT_MODE) ? process.env.BILLING_DEFAULT_MODE : 'off',
    // Which billing modes get low / zero credit emails. Default: only businesses that are really charged (enforce). In 'shadow' nobody is charged and in 'off' there is no
    // balance to speak of, so a "you are running low" email would be wrong. A deployment may add 'shadow' (e.g. to rehearse the emails); 'off' is never allowed.
    lowBalanceEmailModes: (process.env.BILLING_LOW_BALANCE_EMAIL_MODES || 'enforce').split(',').map((m) => m.trim()).filter((m) => m === 'enforce' || m === 'shadow'),
    lowBalancePercent: Number(process.env.BILLING_LOW_BALANCE_PERCENT) > 0 && Number(process.env.BILLING_LOW_BALANCE_PERCENT) < 100 ? Number(process.env.BILLING_LOW_BALANCE_PERCENT) : 20,
    // a hold tied to a provider job (a video render) is never swept before this many minutes: the job may legitimately still be running. After it, the outcome is treated as failed and the credits go back.
    operationMaxMinutes: Number(process.env.BILLING_OPERATION_MAX_MINUTES) > 0 ? Number(process.env.BILLING_OPERATION_MAX_MINUTES) : 360,
    staleHoldMinutes: Number(process.env.BILLING_STALE_HOLD_MINUTES) > 0 ? Number(process.env.BILLING_STALE_HOLD_MINUTES) : 30,
    // The most paid provider calls the system's own upkeep (not a customer's action) may make for one business per day. 0 = no cap.
    systemAiDailyCap: Number(process.env.SYSTEM_AI_DAILY_CAP) > 0 ? Math.floor(Number(process.env.SYSTEM_AI_DAILY_CAP)) : 0,
  },

  // Payments (India, INR). PAYMENT_PROVIDER: none (checkout is closed), razorpay (real), or fake (tests / local only - refused in production).
  payments: {
    provider: ['razorpay', 'fake'].includes(process.env.PAYMENT_PROVIDER) ? process.env.PAYMENT_PROVIDER : 'none',
    razorpayKeyId: process.env.RAZORPAY_KEY_ID || '',
    razorpayKeySecret: process.env.RAZORPAY_KEY_SECRET || '',
    razorpayWebhookSecret: process.env.RAZORPAY_WEBHOOK_SECRET || '',
    topupValidDays: Number(process.env.TOPUP_VALID_DAYS) > 0 ? Math.floor(Number(process.env.TOPUP_VALID_DAYS)) : 365,
  },
  // Who the invoices are from. GST invoices need the seller's registered name, GSTIN, address and state code (the first two digits of the GSTIN).
  seller: {
    name: process.env.SELLER_LEGAL_NAME || '',
    gstin: process.env.SELLER_GSTIN || '',
    stateCode: process.env.SELLER_STATE_CODE || '',
    address: process.env.SELLER_ADDRESS || '',
    email: process.env.SELLER_EMAIL || '',
    gstRatePercent: Number(process.env.GST_RATE_PERCENT) >= 0 && process.env.GST_RATE_PERCENT ? Number(process.env.GST_RATE_PERCENT) : 18,
    sac: process.env.SELLER_SAC || '998314', // SAC for information technology / SaaS services
  },

  invoicePrefix: (process.env.INVOICE_PREFIX || 'INV').replace(/[^A-Za-z0-9-]/g, '').slice(0, 3) || 'INV', // the whole invoice number may be at most 16 characters (GST rule)

  image: {
    provider: process.env.IMAGE_PROVIDER || 'gemini',
    // Native Gemini image-output model (via generateContent), not the
    // separate Imagen line — generateImages() turned out to be deprecated
    // and Vertex-AI-only, discovered from the SDK's own error message.
    // Verify this exact string against what's available on your key.
    model: process.env.IMAGE_MODEL || 'gemini-2.5-flash-image',
    geminiApiKey: process.env.GEMINI_API_KEY,
    // how long a carousel waits for its generated background picture before drawing without it
    masterTimeoutMs: parseInt(process.env.CAROUSEL_MASTER_TIMEOUT_MS, 10) || 90000,
  },

  carousel: {
    // a separate generated picture per slide for product-led carousels; 'false' returns to the shared background (fewer image calls)
    slideImages: process.env.CAROUSEL_SLIDE_IMAGES !== 'false',
    // place a transparent product PNG into generated scenes instead of letting the model redraw it
    composite: process.env.CAROUSEL_COMPOSITE !== 'false',
  },

  tts: {
    provider: process.env.TTS_PROVIDER || 'google',
    // Falls back to the Gemini key if a separate one isn't set - these are
    // different Google APIs (Cloud Text-to-Speech vs. the Gemini
    // Developer API) and the same key may or may not have both enabled.
    // Untested from this environment (no network route to Google's API at
    // all) - set TTS_GOOGLE_API_KEY explicitly if the shared key doesn't work.
    googleApiKey: process.env.TTS_GOOGLE_API_KEY || process.env.GEMINI_API_KEY,
  },

  // Used to encrypt OAuth access tokens at rest (see utils/tokenEncryption.util.js) -
  // these grant real access to a user's actual social accounts, unlike our
  // own AI provider keys. Must be a 64-char hex string (32 bytes).
  encryptionKey: process.env.ENCRYPTION_KEY,
  // Older keys, comma-separated, kept ONLY so values written with them can still be read while they are re-encrypted with ENCRYPTION_KEY
  // (node scripts/rotate-encryption-key.js). Empty in normal running. Never change ENCRYPTION_KEY without putting the old key here first.
  encryptionPreviousKeys: process.env.ENCRYPTION_PREVIOUS_KEYS || '',

  // Online stores a business can connect so real orders can be reported to the ad platforms. Leave a provider's keys unset to hide its "Connect" option.
  stores: {
    shopify: {
      // From the app in the Shopify Dev Dashboard / Partner Dashboard (Client ID and Client secret). The secret also signs every webhook Shopify sends.
      clientId: process.env.SHOPIFY_CLIENT_ID,
      clientSecret: process.env.SHOPIFY_CLIENT_SECRET,
      // Orders are all that is needed. Customer name/email/phone/address arrive only when the app has "protected customer data" access in the Dashboard.
      scopes: process.env.SHOPIFY_SCOPES || 'read_orders',
      apiVersion: process.env.SHOPIFY_API_VERSION || '2026-10',
    },
  },
  meta: {
    appId: process.env.META_APP_ID,
    appSecret: process.env.META_APP_SECRET,
    redirectUri: process.env.META_REDIRECT_URI || 'http://localhost:5050/api/v1/social-accounts/callback/meta',
    // Meta deprecates Graph API versions on a schedule - configurable so a
    // version bump is a config change, not a code change.
    graphApiVersion: process.env.META_GRAPH_API_VERSION || 'v25.0',
    // The Marketing API has its own separate, faster-moving deprecation
    // schedule from the Graph API above (confirmed as of this build: v23.0
    // expired June 9 2026, v24.0 is the oldest still-supported version,
    // v25.0 - released Feb 18 2026 - is Meta's own recommended current
    // version). Kept as a distinct variable rather than reusing
    // graphApiVersion since the two are on different clocks and Step 30
    // shouldn't risk destabilizing Steps 26-29's already-working version.
    marketingApiVersion: process.env.META_MARKETING_API_VERSION || 'v25.0',
    // Optional. Paste the code from Events Manager > Test events to see purchases arrive there without counting them as real ones. Leave empty in normal use.
    conversionsTestEventCode: (process.env.META_CAPI_TEST_EVENT_CODE || '').trim(),
    adsRedirectUri: process.env.META_ADS_REDIRECT_URI || 'http://localhost:5050/api/v1/meta-ads/callback',
    // "Instagram API with Instagram Login": connects an Instagram Business/Creator account directly, with no Facebook Page.
    // It is a separate login with its own App ID and secret (Meta app dashboard -> Instagram -> API setup with Instagram login),
    // which are NOT the same as META_APP_ID / META_APP_SECRET. Leave unset to hide the "Connect Instagram" option.
    instagramLogin: {
      appId: process.env.INSTAGRAM_APP_ID,
      appSecret: process.env.INSTAGRAM_APP_SECRET,
      redirectUri: process.env.INSTAGRAM_REDIRECT_URI || 'http://localhost:5050/api/v1/social-accounts/callback/instagram',
    },
  },
  google: {
    adsClientId: process.env.GOOGLE_ADS_CLIENT_ID,
    adsClientSecret: process.env.GOOGLE_ADS_CLIENT_SECRET,
    // OPTIONAL. Google sunset developer tokens on 2026-09-09: API access levels now
    // attach to the Google Cloud project that owns the OAuth client above, and the
    // developer-token header is accepted and ignored (Google says a future major
    // version will reject it). It is sent only when this is set - existing setups keep
    // working unchanged, and removing the variable is all it takes to stop sending it.
    adsDeveloperToken: process.env.GOOGLE_ADS_DEVELOPER_TOKEN,
    adsRedirectUri: process.env.GOOGLE_ADS_REDIRECT_URI || 'http://localhost:5050/api/v1/google-ads/callback',
    // Major version only (see parseGoogleAdsApiVersion). Defaults to v25 (released
    // 2026-07-22; its sunset is August 2027). v24 sunsets May 2027, so it still works
    // but is on a clock. v25 is a major release with breaking changes - none of which
    // touch the resources this app uses (checked against Google's v25 release notes) -
    // and it adds one account-side requirement: a Google Cloud project with only TEST
    // access level now gets CLOUD_PROJECT_NOT_APPROVED_FOR_PRODUCTION on real accounts.
    adsApiVersion: parseGoogleAdsApiVersion(process.env.GOOGLE_ADS_API_VERSION),
  },
  fal: {
    // Powers real AI video generation (Seedance, via fal.ai's unified
    // API) for UGC/cinematic-style Reels - genuinely different from the
    // existing ffmpeg slideshow pipeline, since this produces actual
    // AI-generated motion from a real product photo, not a still image
    // with pan/zoom effects.
    apiKey: process.env.FAL_KEY,
    // how long a request waits for the provider before treating the outcome as UNKNOWN (the job keeps running on the provider and is recovered later)
    waitTimeoutMs: Number(process.env.FAL_WAIT_TIMEOUT_MS) > 0 ? Number(process.env.FAL_WAIT_TIMEOUT_MS) : 8 * 60000,
    // The Fast tier - real, current pricing puts this meaningfully
    // cheaper than Google's Veo for comparable short-form social output
    // (confirmed as of this build: roughly $0.02-$0.09/sec on Seedance
    // Fast vs $0.15-$0.40+/sec on Veo). Configurable in case a cheaper or
    // better-fit model becomes the better default later.
    videoModel: process.env.FAL_VIDEO_MODEL || 'bytedance/seedance-2.0/fast/image-to-video',
  },
};
