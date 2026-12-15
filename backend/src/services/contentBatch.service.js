const crypto = require('crypto');
const { Op } = require('sequelize');
const credits = require('./credit.service');
const { sequelize, ContentBatch, ContentBatchItem, CalendarEntry, Hook, Caption, Creative, Video, Carousel, Product, SocialPost } = require('../models');
const { assertMembership } = require('./organizationAccess.service');
const calendarGeneration = require('./calendarGeneration.service');
const { generateHooks } = require('./hookGeneration.service');
const { createHook } = require('./hook.service');
const { generateCaptions } = require('./captionGeneration.service');
const { buildPack } = require('./contextPack.service');
const { reviewPost } = require('./contentPipeline.service');
const { createCaption } = require('./caption.service');
const { generateCreative } = require('./creativeGeneration.service');
const contentMemory = require('./contentMemory');
const dnaGuidance = require('./contentDna/guidance');
const { STEERING_TARGET } = require('./contentDna/lineage');
const { generateReel } = require('./videoGeneration.service');
const { generateCarousel } = require('./carouselGeneration.service');
const { createPost, approvePost } = require('./socialPost.service');
const businessTimezone = require('./businessTimezone.service');
const { zonedToUtc, formatInZone } = require('../utils/timezone.util');
const { recordApplications } = require('./learning.service');
const { parseAiJson } = require('../utils/parseAiJson.util');
const aiProvider = require('./ai');
const AppError = require('../errors/AppError');
const { runDetached } = require('../utils/requestContext.util');

const EDITOR_ROLES = ['owner', 'admin', 'editor'];
const MAX_COUNT = 20; // matches Content Calendar's own cap, for consistency

// Honest scope, stated directly in the prompt itself: a real mood/genre
// suggestion for the person to search for in the platform's own audio
// library, never a specific song title or embedded audio - actual song
// selection would need a licensed music catalog this platform doesn't
// have access to, and recommending copyrighted tracks by name without
// one would be a real, meaningful overstatement of what's actually here.
const VIDEO_PLAN_SYSTEM_PROMPT = `You are deciding how to produce one piece of content from a real content calendar plan. First, decide whether this entry's format calls for a real video (Reels, TikTok-style shorts, YouTube Shorts) rather than a static image - most calendar formats (Carousel, single image post, blog post, email) do NOT need a video.

If it IS video-appropriate, also pick which style genuinely fits this specific piece of content and platform, from EXACTLY these 3 values: ugc, cinematic, voiceover. Pick "ugc" for authentic/testimonial/relatable content, "cinematic" for brand/premium/aspirational content, "voiceover" when the idea is best explained by someone narrating over the footage (e.g. a how-to, a feature explainer).

Also suggest a real, specific music mood/genre/style that fits this content's tone - concrete enough to search for in Instagram or TikTok's own audio library (e.g. "upbeat pop, high-energy, 120+ BPM"). NEVER name a specific song, artist, or track.

If a list of real available products is given below, also decide which ONE product (if any) is the genuine best fit for this specific piece of content, based on its topic and concept - not just the first or most popular product. A post about a morning routine fits a different product than a post about evening wind-down, even from the same catalogue. For general or lifestyle content aimed at the same audience the products serve, prefer picking the most reasonably-relevant product over declining - a real product photo makes a post more effective than a generic one even when the connection isn't hyper-literal. Only decline with null when the content is genuinely unrelated to everything in the catalogue (e.g. a general company announcement, or a topic in a completely different category).

Respond with ONLY a JSON object: {"isVideoFormat": boolean, "videoStyle": "ugc" | "cinematic" | "voiceover" | null, "audioSuggestion": "string", "bestProductName": "string" | null}`;

const VALID_VIDEO_STYLES_FOR_PLAN = ['ugc', 'cinematic', 'voiceover'];

// Deterministic, not an AI decision - the Content Calendar already sets
// format explicitly (its own prompt gives "Carousel" as a real example
// value), so this just reads that real, already-made decision rather
// than asking the model to re-decide something already decided.
const isCarouselFormat = (format) => typeof format === 'string' && format.toLowerCase().includes('carousel');

// Simple, deterministic, non-AI fallback used only if the real AI
// decision genuinely fails twice in a row (network issue, repeated
// safety block, anything). Picks whichever candidate shares the most
// keyword overlap with the topic/content, falling back to the first
// candidate if nothing overlaps at all. This is a deliberately modest
// heuristic - the point isn't to match the AI's judgment, it's to
// guarantee the item still gets grounded in a REAL product rather than
// silently ending up with none purely because of an AI-side hiccup.
// A planned social post goes through the full pipeline: topic + concept -> creative brief -> visual concept -> image -> typography -> quality check.
// The headline printed on the picture is the calendar entry's hook.
const postPipeline = (entry, pillarName, memoryText, memory, dna) => ({
  composeBrief: true,
  concept: { topic: entry.topic, contentConcept: entry.contentConcept, hook: entry.hook, pillarName, ...(memoryText !== undefined ? { memoryText, memory } : {}), ...(dna !== undefined ? { dna } : {}) },
  overlay: { headline: entry.hook },
  // One picture per post, never more: extra candidates would be paid for and saved to the Images library without anyone asking for them. A picture that did not pass every
  // check is kept and flagged on its post (see creativeNote), and the person can regenerate it from the post.
  candidates: 1,
});

// What this brand's own published posts showed works, for ONE planned piece. Every Nth piece (by its calendar entry's id, so it holds across batches of any size) is an
// exploration slot that is told to step outside the pattern; the rest follow it. Never throws: a piece must not fail because its guidance could not be read.
const dnaForEntry = (organizationId, calendarEntryId) => dnaGuidance.forOrg(organizationId, { explore: dnaGuidance.isExploreSlot(Number(calendarEntryId) - 1) });

const keywordFallbackProductMatch = (topic, format, contentConcept, availableProducts) => {
  if (!availableProducts.length) return null;
  const haystack = `${topic} ${format} ${contentConcept || ''}`.toLowerCase();
  const scored = availableProducts.map((p) => {
    const words = `${p.name} ${p.category || ''} ${p.usp || ''} ${p.targetAudience || ''}`
      .toLowerCase()
      .split(/\W+/)
      .filter((w) => w.length > 3);
    const score = words.filter((w) => haystack.includes(w)).length;
    return { product: p, score };
  });
  scored.sort((a, b) => b.score - a.score);
  return scored[0].product.name;
};

const requestVideoPlan = async (topic, format, contentConcept, availableProducts, maxTokens) => {
  const productContext = availableProducts.length
    ? `\n\nReal available products (pick the best match, or null if none genuinely fit):\n${availableProducts
        .map((p) => `- ${p.name}${p.category ? ` (${p.category})` : ''}${p.usp ? `: ${p.usp}` : ''}${p.targetAudience ? ` - for ${p.targetAudience}` : ''}`)
        .join('\n')}`
    : '';
  const raw = await aiProvider.generateText({
    json: true,
    system: VIDEO_PLAN_SYSTEM_PROMPT,
    prompt: `Topic: ${topic}\nFormat: ${format}\nContent: ${contentConcept || ''}${productContext}`,
    maxTokens,
  });
  const parsed = parseAiJson(raw) || {};
  if (!Object.keys(parsed).length) {
    throw new Error(`Response could not be parsed as JSON (${raw.length} characters).`);
  }
  const normalize = (s) => (typeof s === 'string' ? s.trim().toLowerCase() : '');
  const matchedProduct = availableProducts.find((p) => normalize(p.name) === normalize(parsed.bestProductName));
  // A non-null name that matches nothing real is very likely a typo or
  // hallucination, not a deliberate "none fit" decision (that would be
  // an explicit null) - worth retrying/falling back rather than
  // silently discarding what was clearly an attempt to pick something.
  if (parsed.bestProductName != null && !matchedProduct) {
    throw new Error(`AI named a product that doesn't match any real product in the catalogue: "${parsed.bestProductName}"`);
  }
  return {
    isVideoFormat: parsed.isVideoFormat === true && VALID_VIDEO_STYLES_FOR_PLAN.includes(parsed.videoStyle),
    videoStyle: VALID_VIDEO_STYLES_FOR_PLAN.includes(parsed.videoStyle) ? parsed.videoStyle : null,
    audioSuggestion: parsed.audioSuggestion || null,
    bestProductName: matchedProduct?.name || null,
  };
};

const planVideoDecision = async (topic, format, contentConcept, availableProducts = []) => {
  // Scales with catalogue size - a large product list needs real room
  // to reason through every option plus produce the full JSON response.
  const baseMaxTokens = 600 + availableProducts.length * 150;
  try {
    return await requestVideoPlan(topic, format, contentConcept, availableProducts, baseMaxTokens);
  } catch (firstErr) {
    console.error('[contentBatch] video plan decision failed on first attempt, retrying with a larger token budget:', firstErr.message);
    try {
      // Double the budget on retry - covers both a transient issue and
      // a genuine MAX_TOKENS cutoff that the base estimate undershot.
      return await requestVideoPlan(topic, format, contentConcept, availableProducts, baseMaxTokens * 2);
    } catch (secondErr) {
      console.error('[contentBatch] video plan decision failed again on retry - falling back to keyword matching so the item still gets a real product:', secondErr.message);
      return {
        isVideoFormat: false,
        videoStyle: null,
        audioSuggestion: null,
        bestProductName: keywordFallbackProductMatch(topic, format, contentConcept, availableProducts),
      };
    }
  }
};

// Builds one complete, ready-to-review post: a real persisted calendar
// entry, hook, one caption per requested platform, one generated
// creative, and an audio mood suggestion - orchestrating four already-
// real, already-tested generation services rather than re-implementing
// any of their prompts.
// Shared by both the initial per-entry generation and every later
// regenerate/switch action - an explicit product (forced at the batch
// level, or passed directly to a regenerate call) always wins, otherwise
// this asks the same real "which product genuinely fits" question a
// regeneration deserves just as much as the original generation did.
const resolveBestProductForEntry = async (organizationId, entry, explicitProductName) => {
  if (explicitProductName) return explicitProductName;
  const products = await Product.findAll({
    where: { organizationId },
    attributes: ['name', 'category', 'usp', 'targetAudience', 'images'],
  }).then((rows) => rows.filter((p) => p.images?.length > 0));
  if (!products.length) return null;
  // With exactly one real candidate, there's no actual decision to make -
  // asking the AI anyway only introduces a chance it declines with "none
  // genuinely relate" even when a single-product business would
  // reasonably want that product featured regardless of how directly the
  // day's topic relates to it.
  if (products.length === 1) return products[0].name;
  const decision = await planVideoDecision(entry.topic, entry.format, entry.contentConcept, products);
  return decision.bestProductName;
};

// Real AI videos inside a batch are the costly part of it. One request can make several, so each one is checked and paid for on its own, here, not only at the route:
//   - a cap per batch and a cap per workspace per hour (counted from the videos themselves, so repeated batches cannot get around it);
//   - when credits are enforced, its own hold at the video price (content_item_video) taken BEFORE the provider is called, tied to that one video, and settled by what happened to it.
//     The batch's per-item price covers the text and picture work; a video is paid for on top, the same as asking for a video on its own.
// A post that cannot get a video (a limit, not enough credits) is still made, without one, and says why.
const REELS_PER_BATCH = Math.max(0, Number(process.env.BATCH_MAX_REELS ?? 5));
const REELS_PER_HOUR = Math.max(0, Number(process.env.WORKSPACE_REELS_PER_HOUR ?? 10));

const reelPermit = async (organizationId, userId, state) => {
  if (state.made >= REELS_PER_BATCH) return { ok: false, note: `A batch makes at most ${REELS_PER_BATCH} real videos. This post has no video: use Regenerate video on it.` };
  const lastHour = await Video.count({ where: { organizationId, generationMethod: 'ai_reel', createdAt: { [Op.gt]: new Date(Date.now() - 60 * 60 * 1000) } } });
  if (lastHour >= REELS_PER_HOUR) return { ok: false, note: `Video limit reached for now (${REELS_PER_HOUR} an hour for this workspace). This post has no video: try Regenerate video later.` };
  let hold = null;
  if ((await credits.getMode(organizationId)) === 'enforce') {
    const price = await credits.priceOf('content_item_video');
    if (price) {
      try {
        ({ hold } = await credits.reserve({ organizationId, actionKey: 'content_item_video', amount: price, userId, route: 'content-batches (video)' }));
      } catch (err) {
        if (err && err.code === 'INSUFFICIENT_CREDITS') return { ok: false, note: `Not enough credits for a video on this post (${price} credits). Add credits, then use Regenerate video on it.` };
        throw err;
      }
    }
  }
  state.made += 1;
  return { ok: true, hold };
};

// What the reel's outcome means for its hold. A video still pending keeps the hold: it is tied to the provider job, and recovery keeps or gives back the credits when the job's result is known.
const settleReelHold = async (hold, video) => {
  if (!hold) return;
  if (video && video.status === 'completed') await credits.commit(hold.id);
  else if (!video || video.status === 'failed') await credits.release(hold.id, 'video not delivered');
};

// The planned day, as a calendar entry plus the (still empty) batch item that will become its post.
const createItemShell = async (organizationId, batchId, entry, status) => {
  const calendarEntry = await CalendarEntry.create({
    organizationId,
    scheduledDate: entry.date,
    pillarName: entry.pillar,
    platform: entry.platform,
    format: entry.format,
    topic: entry.topic,
    objective: entry.objective,
    hook: entry.hook,
    cta: entry.cta,
    contentConcept: entry.contentConcept,
    hashtags: entry.hashtags,
    bestTime: entry.bestTime,
    source: 'ai_generated',
  });
  const item = await ContentBatchItem.create({ batchId, organizationId, calendarEntryId: calendarEntry.id, status });
  return { calendarEntry, item };
};

// A planned day read back from its calendar entry, in the shape the generation below works with.
const entryOfRow = (row) => ({
  date: row.scheduledDate, pillar: row.pillarName, platform: row.platform, format: row.format, topic: row.topic, objective: row.objective, hook: row.hook, cta: row.cta,
  contentConcept: row.contentConcept, hashtags: row.hashtags, bestTime: row.bestTime,
});

// All of one post in one go (the plan, then the post). The background worker does the two steps apart; this is kept for callers that want the finished item.
const generateBatchItem = async (organizationId, userId, batchId, entry, platforms, productName, availableProducts = [], reelState = { made: 0 }) => {
  const { calendarEntry, item } = await createItemShell(organizationId, batchId, entry, 'generating');
  return fillBatchItem(organizationId, userId, item, calendarEntry, entry, platforms, productName, availableProducts, reelState);
};

// Writes one planned post: hook, captions, quality check, video / carousel / picture. It never throws: a post that cannot be made is left `failed` with the reason.
const fillBatchItem = async (organizationId, userId, item, calendarEntry, entry, platforms, productName, availableProducts = [], reelState = { made: 0 }) => {
  // Creative DNA: what this brand's own posts showed works. Recorded against the entry, so the post's result can later be credited (or not) to those learnings.
  const dna = await dnaForEntry(organizationId, calendarEntry.id);
  try {
    await recordApplications({ organizationId, platform: dnaGuidance.PLATFORM, targetType: STEERING_TARGET, targetId: calendarEntry.id, selections: dna.selections });
  } catch (err) {
    console.error(JSON.stringify({ event: 'content_dna_record_failed', errorType: err && err.name }));
  }

  // Content Memory for this item: everything recent except the entry being made, so it avoids its predecessors (earlier items of this very batch included)
  const { text: memoryText, memory } = await contentMemory.forOrg(organizationId, { excludeEntryIds: [calendarEntry.id] });
  let qualityNote = null;
  let needsReview = false;
  try {
    // The words of the post: GENERATE the captions around the planned hook -> QUALITY JUDGE -> improve and generate again if they are weak. A judge that cannot
    // run leaves the first draft as it was.
    // The same pipeline as the manual Create Content flow: one context pack for this piece, the same quality rubric, the same claim guard, the same provenance.
    const pack = await buildPack({ organizationId, task: 'social_post', request: { topic: entry.topic, pillarName: entry.pillar, cta: entry.cta, productName: productName || undefined, platforms } });
    const firstDraft = {
      hookText: entry.hook,
      captions: await generateCaptions(organizationId, userId, { topic: entry.topic, pillarName: entry.pillar, hookText: entry.hook, platforms, memoryText, dna, pack }),
    };
    const reviewed = await reviewPost({ organizationId, userId, pack, entry, platforms, draft: firstDraft, memoryText, memory, source: 'batch', subjectType: 'batch_item', subjectId: item.id });
    const judged = { draft: reviewed.draft };
    const hook = await createHook(organizationId, userId, {
      text: judged.draft.hookText,
      hookType: 'benefit', // Content Calendar's own hook text doesn't carry a hookType classification - a reasonable default, refinable via regeneration
      topic: entry.topic,
      pillarName: entry.pillar,
      source: 'ai_generated',
    });
    for (const [i, variant] of judged.draft.captions.entries()) {
      await createCaption(organizationId, userId, {
        platform: variant.platform,
        topic: entry.topic,
        text: variant.text,
        hashtags: variant.hashtags,
        pillarName: entry.pillar,
        hookId: hook.id,
        contentBatchItemId: item.id,
        source: 'ai_generated',
        qualityStatus: reviewed.captionStatuses[i],
        qualityEvaluationId: reviewed.quality.evaluationId,
        generationProvenance: reviewed.provenance,
      });
    }
    const q = reviewed.quality;
    needsReview = ['failed', 'needs_review', 'unjudged'].includes(q.status);
    if (q.status === 'failed') qualityNote = `Quality check: blocked. ${q.reasons.join(' ')} Edit the copy before scheduling.`;
    else if (q.status === 'needs_review') qualityNote = `Quality judge: ${q.verdict} (${q.overall}/10) after ${q.rounds} improvement round(s). Review the copy before posting.`;
    else if (q.status === 'unjudged') qualityNote = 'Quality check did not run for this copy. Read it before posting.';

    // One combined decision: does this entry's format call for a real
    // video, which style, and - when no single product was forced for
    // the whole batch - which real product (if any) is the genuine best
    // fit for this specific day's content, rather than guessing or
    // leaving every entry without a product just because the batch
    // itself didn't pin one down. With exactly one real candidate
    // available, skip the AI decision entirely - there's no genuine
    // choice to make, and asking anyway only risks an overly cautious
    // "none genuinely relate" even when a single-product business would
    // reasonably want that product featured regardless.
    const candidateProducts = productName ? [] : availableProducts;
    const videoPlan =
      candidateProducts.length === 1
        ? await planVideoDecision(entry.topic, entry.format, entry.contentConcept, []).then((p) => ({ ...p, bestProductName: candidateProducts[0].name }))
        : await planVideoDecision(entry.topic, entry.format, entry.contentConcept, candidateProducts);
    const resolvedEntryProductName = productName || videoPlan.bestProductName;

    let creativeId = null;
    let videoId = null;
    let pendingVideoId = null;
    let carouselId = null;
    let creativeNote = null;

    if (videoPlan.isVideoFormat) {
      // Real AI-generated Reel (via fal.ai's Seedance model) grounded in
      // a real product photo - genuinely different output from the
      // static-image path below, matching whichever style the plan
      // itself decided fits this piece of content.
      let permit = { ok: false, note: 'Video generation did not start - add one manually.' };
      try {
        permit = await reelPermit(organizationId, userId, reelState);
        if (!permit.ok) creativeNote = permit.note;
        else {
          let video = null;
          try {
            video = await generateReel(organizationId, userId, {
              topic: entry.topic,
              contentConcept: entry.contentConcept,
              videoStyle: videoPlan.videoStyle,
              productName: resolvedEntryProductName || undefined,
              dna,
              hold: permit.hold,
            });
          } finally {
            // threw before any video existed (no product, no photos): nothing was made, so nothing is charged; otherwise by the video's own outcome
            await settleReelHold(permit.hold, video).catch((e) => console.error(`[contentBatch] could not settle the video credits for item ${item.id}:`, e.message));
          }
          if (video.status === 'completed') videoId = video.id;
          else if (video.status === 'pending') pendingVideoId = video.id; // the post waits for THIS video; settlePendingVideos attaches it when it is delivered
          else creativeNote = video.errorMessage || 'Video generation did not complete - add one manually.';
        }
      } catch (err) {
        console.error(`[contentBatch] reel generation skipped for item ${item.id}:`, err.message);
        creativeNote = err.message?.includes('has no photos')
          ? 'No product photos available yet - add a product to generate a real video for this post.'
          : 'Video generation failed - add one manually.';
      }
    } else if (isCarouselFormat(entry.format)) {
      // The Content Calendar itself already planned this as a real
      // multi-slide Carousel, not a single image - this was previously
      // silently downgraded to one static image regardless of the
      // planned format, the exact same class of gap the video wiring
      // fixed, just for a different content type.
      try {
        const carousel = await generateCarousel(organizationId, userId, {
          topic: entry.topic,
          pillarName: entry.pillar,
          productName: resolvedEntryProductName || undefined,
          useProductPhoto: !!resolvedEntryProductName,
          memoryText,
          memory,
          dna,
        });
        if (carousel?.status === 'completed') carouselId = carousel.id;
        else creativeNote = carousel?.errorMessage || 'Carousel generation did not complete - add one manually.';
      } catch (err) {
        console.error(`[contentBatch] carousel generation skipped for item ${item.id}:`, err.message);
        creativeNote = err.message || 'Carousel generation failed - add one manually.';
      }
    } else {
      // Creative generation always requires a real reference (an uploaded
      // image or a product with photos) - a deliberate, pre-existing rule
      // in Creative Studio, not something to bypass. A person with no
      // product photos yet shouldn't lose an otherwise complete hook and
      // caption set over it, so this failing is non-fatal to the item -
      // it's left without a creative, clearly, rather than failing
      // everything generated so far.
      try {
        const [creative] = await generateCreative(organizationId, userId, {
          creativeType: 'social_post',
          prompt: `${entry.topic}. ${entry.contentConcept || ''}`.trim(),
          pillarName: entry.pillar,
          productName: resolvedEntryProductName || undefined,
        }, undefined, postPipeline(entry, entry.pillar, memoryText, memory, dna));
        if (creative?.status === 'completed') {
          creativeId = creative.id;
          const judge = creative.quality && creative.quality.judge;
          if (creative.quality && creative.quality.passed === false) creativeNote = `Quality judge: the picture ${judge ? `scored ${judge.overall}/10 (${judge.verdict})` : 'did not pass its checks'}. Consider regenerating it.`;
        } else creativeNote = creative?.errorMessage || 'Creative generation did not complete - add one manually.';
      } catch (err) {
        console.error(`[contentBatch] creative generation skipped for item ${item.id}:`, err.message);
        creativeNote = err.message?.includes('reference image')
          ? 'No product photos available yet - add a product or upload a creative manually for this post.'
          : err.message || 'Creative generation failed - add one manually.';
      }
    }

    await item.update({
      hookId: hook.id,
      creativeId,
      videoId,
      pendingVideoId,
      carouselId,
      audioSuggestion: videoPlan.audioSuggestion,
      status: 'ready',
      needsReview,
      claimedUntil: null,
      errorMessage: [creativeNote, qualityNote].filter(Boolean).join(' ') || null,
    });
  } catch (err) {
    console.error(`[contentBatch] item generation failed for calendar entry ${calendarEntry.id}:`, err.message);
    await item.update({ status: 'failed', claimedUntil: null, errorMessage: String(err.message || 'Generation failed.').slice(0, 1000) });
  }

  return item;
};

// ---- the batch, generated in the background ---------------------------------------------------------------------------------------------------------------
// Making a batch of posts takes minutes (text, quality checks, pictures, and videos that can take eight minutes each), far longer than a web request or a proxy will wait.
// So the request only checks and records the batch and answers at once; a worker then plans the days and writes the posts one by one, and the screen follows the progress.
//   - the work is DURABLE: the plan and every post are rows in the database. A worker holds a short lease on its batch and renews it; if the process dies the lease runs out and
//     any other process (the scheduler looks every minute) carries on from the posts that are still waiting.
//   - every post is independent: its own credits, its own failure, its own retry. A post that fails does not stop the others.
//   - the batch's own status follows its posts: generating (some still waiting or running) -> ready (all made) | partial (some failed) | failed (all failed, or no plan).
const RUNNER_LEASE_MS = 3 * 60 * 1000;
const ITEM_LEASE_MS = 25 * 60 * 1000; // one post can wait up to ~9 minutes for a video, on top of its text and pictures
const MAX_ATTEMPTS = 3;
const inflight = new Set();
const newToken = () => crypto.randomBytes(12).toString('hex');


// Is a caption that is marked "failed" really blocked, and why, in plain words. It is blocked when
//   - its OWN text makes a promise the business never stated (a price, a discount, a guarantee, a deadline), or
//   - the quality reviewer rejected the post as a whole (its reasons were kept with the post).
// A caption marked failed only because it sat next to a problem (the other platform's caption or the opening line, which older batches stamped on every caption) has nothing wrong with
// it, so it is not blocked. Worked out from the caption's current text, so it stays right after the person edits it.
const captionBlock = async (organizationId, caption) => {
  if (!caption || caption.qualityStatus !== 'failed') return { blocked: false, reasons: [] };
  const { checkClaims } = require('./qualityJudge/claims');
  const { claimFactsFor } = require('./contentPipeline.service');
  const provenance = caption.generationProvenance || {};
  const claims = checkClaims(caption.text || '', await claimFactsFor(organizationId, provenance));
  if (claims.blocked.length) return { blocked: true, reasons: claims.blocked.map((c) => c.reason) };
  const q = provenance.quality || {};
  if (q.verdict === 'reject' && !provenance.editedAfterCheck) {
    const why = (q.reasons || []).filter(Boolean);
    return { blocked: true, reasons: why.length ? why.map((r) => `The quality reviewer rejected this post: ${r}`) : ['The quality reviewer rated this post too weak to post as written.'] };
  }
  return { blocked: false, reasons: [] };
};
const captionProblems = async (organizationId, caption) => (await captionBlock(organizationId, caption)).reasons;

const publicBatch = (batch, counts) => { const { runnerToken, runnerUntil, ...rest } = batch.toJSON(); return { ...rest, counts }; };

const bucketOf = (status) => (['ready', 'approved', 'scheduled'].includes(status) ? 'ready' : status);
const countsOf = (items) => {
  const c = { total: items.length, queued: 0, generating: 0, ready: 0, failed: 0, needsReview: 0, videoPending: 0 };
  for (const it of items) {
    c[bucketOf(it.status)] += 1;
    if (it.pendingVideoId) c.videoPending += 1;
    if (it.needsReview && bucketOf(it.status) === 'ready') c.needsReview += 1;
  }
  return c;
};
// the parent's status from how its posts ended
const statusFromCounts = (c) => {
  if (c.queued + c.generating > 0) return 'generating';
  if (c.total === 0 || c.failed === c.total) return 'failed';
  return c.failed > 0 ? 'partial' : 'ready';
};

const finalizeBatch = async (batchId) => {
  const items = await ContentBatchItem.findAll({ where: { batchId }, attributes: ['id', 'status', 'needsReview', 'pendingVideoId'] });
  const status = statusFromCounts(countsOf(items));
  await ContentBatch.update({ status }, { where: { id: batchId, status: 'generating' } }); // a batch that was paused (or deleted) while its last post was being made stays as it is
  return status;
};

const acquireBatch = async (batchId, token) => {
  const now = new Date();
  const [n] = await ContentBatch.update({ runnerToken: token, runnerUntil: new Date(now.getTime() + RUNNER_LEASE_MS) }, { where: { id: batchId, status: 'generating', [Op.or]: [{ runnerUntil: null }, { runnerUntil: { [Op.lt]: now } }] } });
  return n > 0;
};
const renewBatch = async (batchId, token) => {
  const [n] = await ContentBatch.update({ runnerUntil: new Date(Date.now() + RUNNER_LEASE_MS) }, { where: { id: batchId, runnerToken: token, status: 'generating' } });
  return n > 0;
};

// the plan: one calendar entry and one waiting post per planned day, all or nothing
const planBatch = async (batch) => {
  const entries = await calendarGeneration.generateCalendarEntries(batch.organizationId, batch.createdByUserId, batch.startDate, batch.requestedCount);
  if (!entries || !entries.length) throw new AppError('The plan for these days came back empty.', 502, 'AI_PROVIDER_ERROR');
  await sequelize.transaction(async (t) => {
    for (const entry of entries) {
      const row = await CalendarEntry.create({
        organizationId: batch.organizationId, scheduledDate: entry.date, pillarName: entry.pillar, platform: entry.platform, format: entry.format, topic: entry.topic, objective: entry.objective,
        hook: entry.hook, cta: entry.cta, contentConcept: entry.contentConcept, hashtags: entry.hashtags, bestTime: entry.bestTime, source: 'ai_generated',
      }, { transaction: t });
      await ContentBatchItem.create({ batchId: batch.id, organizationId: batch.organizationId, calendarEntryId: row.id, status: 'queued' }, { transaction: t });
    }
  });
};

// One post: its own credits (taken first, kept when the post was made, given back when it was not), then the generation.
const runItem = async (batch, item, { availableProducts, reelState, mode }) => {
  const { organizationId, createdByUserId: userId } = batch;
  let hold = null;
  if (mode === 'enforce') {
    const price = await credits.priceOf('content_batch_item');
    if (price) {
      try {
        ({ hold } = await credits.reserve({ organizationId, actionKey: 'content_batch_item', amount: price, userId, route: 'content-batches (post)', idempotencyKey: `batchitem:${item.id}:${item.attempts}` }));
      } catch (err) {
        if (err && err.code === 'INSUFFICIENT_CREDITS') {
          await item.update({ status: 'failed', claimedUntil: null, errorMessage: `Not enough credits to make this post (${price} credits). Add credits, then press Try again.` });
          return;
        }
        throw err;
      }
    }
  }
  const beat = hold ? setInterval(() => { credits.touch(hold.id).catch(() => {}); }, 5 * 60000) : null; // tells the cleanup job this post is still being made
  if (beat) beat.unref();
  try {
    const calendarEntry = await CalendarEntry.findByPk(item.calendarEntryId);
    if (!calendarEntry) throw new AppError('The planned day for this post is gone.', 404, 'NOT_FOUND');
    await fillBatchItem(organizationId, userId, item, calendarEntry, entryOfRow(calendarEntry), batch.platforms, batch.productName, availableProducts, reelState);
  } catch (err) {
    console.error(`[contentBatch] post ${item.id} could not be made:`, err.message);
    await item.update({ status: 'failed', claimedUntil: null, errorMessage: String(err.message || 'Generation failed.').slice(0, 1000) }).catch(() => {});
  } finally {
    if (beat) clearInterval(beat);
  }
  // the batch was deleted while this post was being made: the post is gone, and its credits go back
  try { await item.reload(); } catch (e) { if (hold) await credits.release(hold.id, 'batch deleted').catch(() => {}); return; }
  if (hold) await (item.status === 'failed' ? credits.release(hold.id, 'post not made') : credits.commit(hold.id)).catch((e) => console.error(`[contentBatch] could not settle the credits of post ${item.id}:`, e.message));
};

const runBatch = async (batchId) => {
  const token = newToken();
  if (!(await acquireBatch(batchId, token))) return { skipped: true };
  let held = true;
  const beat = setInterval(async () => { try { if (!(await renewBatch(batchId, token))) held = false; } catch (e) { held = false; } }, RUNNER_LEASE_MS / 4);
  beat.unref();
  try {
    const batch = await ContentBatch.findByPk(batchId);
    const mode = await credits.getMode(batch.organizationId);
    return await runDetached({ organizationId: batch.organizationId, userId: batch.createdByUserId, job: 'content_batch', actionKey: mode === 'off' ? null : 'content_batch_item' }, async () => {
      if (!(await ContentBatchItem.count({ where: { batchId } }))) {
        try {
          await planBatch(batch);
        } catch (err) {
          console.error(`[contentBatch] batch ${batchId} could not be planned:`, err.message);
          await batch.update({ status: 'failed', errorMessage: String(err.message || 'The plan could not be made.').slice(0, 1000) });
          return { planned: false };
        }
      }
      // posts a dead worker left half-way: tried again, up to MAX_ATTEMPTS
      const now = new Date();
      await ContentBatchItem.update({ status: 'failed', claimedUntil: null, errorMessage: 'This post was interrupted again and again. Press Try again.' }, { where: { batchId, status: 'generating', claimedUntil: { [Op.lt]: now }, attempts: { [Op.gte]: MAX_ATTEMPTS } } });
      await ContentBatchItem.update({ status: 'queued', claimedUntil: null }, { where: { batchId, status: 'generating', claimedUntil: { [Op.lt]: now } } });

      const availableProducts = await Product.findAll({ where: { organizationId: batch.organizationId }, attributes: ['name', 'category', 'usp', 'targetAudience', 'images'] })
        .then((products) => products.filter((p) => p.images?.length > 0));
      const reelState = { made: await ContentBatchItem.count({ where: { batchId, videoId: { [Op.ne]: null } } }) }; // real videos this batch already has

      while (held) {
        // paused or deleted while a post was being made: that post finishes, no further post is started (so nothing more is charged)
        const live = await ContentBatch.findOne({ where: { id: batchId }, attributes: ['status'] });
        if (!live || live.status !== 'generating') break;
        const next = await ContentBatchItem.findOne({ where: { batchId, status: 'queued' }, order: [['id', 'ASC']] });
        if (!next) break;
        const [claimed] = await ContentBatchItem.update(
          { status: 'generating', attempts: next.attempts + 1, claimedUntil: new Date(Date.now() + ITEM_LEASE_MS), errorMessage: null },
          { where: { id: next.id, status: 'queued' } }
        );
        if (!claimed) continue;
        await next.reload();
        await runItem(batch, next, { availableProducts, reelState, mode });
      }
      if (held) await finalizeBatch(batchId);
      return { planned: true };
    });
  } finally {
    clearInterval(beat);
    await ContentBatch.update({ runnerToken: null, runnerUntil: null }, { where: { id: batchId, runnerToken: token } }).catch(() => {});
  }
};

// Starts (or continues) a batch's worker without making the caller wait for it.
const startInBackground = (batchId) => {
  const p = runBatch(batchId)
    .catch((err) => console.error(`[contentBatch] worker for batch ${batchId} stopped:`, err.message))
    .finally(() => inflight.delete(p));
  inflight.add(p);
  return p;
};
const idle = async () => { while (inflight.size) await Promise.all([...inflight]); };

// Called by the scheduler: a batch still generating whose worker's lease has run out lost its worker (a restart, a crash) - carry on from where it stopped.
const recoverBatches = async ({ limit = 20, organizationId = null } = {}) => {
  const now = new Date();
  const rows = await ContentBatch.findAll({ where: { status: 'generating', ...(organizationId ? { organizationId } : {}), [Op.or]: [{ runnerUntil: null }, { runnerUntil: { [Op.lt]: now } }] }, attributes: ['id'], order: [['id', 'ASC']], limit });
  rows.forEach((r) => startInBackground(r.id));
  return rows.length;
};

const generateBatch = async (organizationId, userId, { count, platforms, startDate, productName }) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const requestedCount = Math.min(Math.max(Number(count) || 1, 1), MAX_COUNT);
  const requestedPlatforms = platforms?.length ? platforms : ['instagram', 'facebook'];

  // one batch at a time per business: two at once only double the cost and the load. The check and the new batch are ONE step under the business's own lock (the same row lock the
  // credits use), so two requests that arrive together cannot both see "none running"; the second waits for the first to commit, sees it, and is refused.
  const batch = await credits.withLock(organizationId, async (t) => {
    if (await ContentBatch.count({ where: { organizationId, status: 'generating' }, transaction: t })) {
      throw new AppError('A batch is still being generated. Wait for it to finish, then make the next one.', 409, 'BATCH_IN_PROGRESS');
    }
    return ContentBatch.create({
      organizationId,
      createdByUserId: userId,
      requestedCount,
      platforms: requestedPlatforms,
      startDate,
      productName: productName || null,
      status: 'generating',
    }, { transaction: t });
  });
  startInBackground(batch.id);
  return publicBatch(batch, { total: 0, queued: 0, generating: 0, ready: 0, failed: 0, needsReview: 0, videoPending: 0 });
};

// One failed post, tried again on its own (its credits are taken again, since the failed try gave them back).
const retryItem = async (organizationId, userId, itemId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const item = await ContentBatchItem.findOne({ where: { id: itemId, organizationId } });
  if (!item) throw new AppError('Content item not found.', 404, 'NOT_FOUND');
  if (item.status !== 'failed') throw new AppError('Only a post that failed can be tried again.', 409, 'NOT_FAILED');
  const [moved] = await ContentBatchItem.update({ status: 'queued', errorMessage: null, claimedUntil: null }, { where: { id: item.id, status: 'failed' } });
  if (!moved) throw new AppError('This post is already being tried again.', 409, 'ALREADY_RUNNING');
  // a paused batch stays paused: the post waits in the queue until the batch is resumed
  const [resumed] = await ContentBatch.update({ status: 'generating', errorMessage: null }, { where: { id: item.batchId, status: { [Op.ne]: 'paused' } } });
  if (resumed) startInBackground(item.batchId);
  return ContentBatchItem.findByPk(item.id);
};


// A video that was still rendering when its post was made: when the provider delivers it, it becomes the post's video; when it fails (the credits were given back by the video's own
// recovery), the post says so. Safe to call at any time and from several places (reading the batch, the scheduler, before scheduling): each change is made only if the post still
// waits for that same video. A post already approved or scheduled keeps what it was scheduled with (the video stays in the Videos library).
const settlePendingVideos = async ({ organizationId = null, batchId = null, itemId = null, limit = 200 } = {}) => {
  const where = { pendingVideoId: { [Op.ne]: null } };
  if (organizationId) where.organizationId = organizationId;
  if (batchId) where.batchId = batchId;
  if (itemId) where.id = itemId;
  const items = await ContentBatchItem.findAll({ where, include: [{ model: Video, as: 'pendingVideo' }], limit });
  const out = { attached: 0, failed: 0, waiting: 0 };
  for (const it of items) {
    const v = it.pendingVideo;
    const mine = { id: it.id, pendingVideoId: it.pendingVideoId };
    if (v && v.status === 'pending') { out.waiting += 1; continue; }
    if (v && v.status === 'completed' && it.status === 'ready') {
      const [n] = await ContentBatchItem.update({ videoId: v.id, creativeId: null, carouselId: null, pendingVideoId: null }, { where: mine });
      if (n) out.attached += 1;
    } else if (v && v.status === 'completed') {
      await ContentBatchItem.update({ pendingVideoId: null }, { where: mine }); // already approved or scheduled with what it had
    } else {
      const why = `The video could not be made${v && v.errorMessage ? `: ${String(v.errorMessage).slice(0, 300)}` : ''}. You were not charged for it. Make it again, or use a picture instead.`;
      const [n] = await ContentBatchItem.update({ pendingVideoId: null, ...(it.status === 'ready' ? { errorMessage: [it.errorMessage, why].filter(Boolean).join(' ').slice(0, 2000) } : {}) }, { where: mine });
      if (n) out.failed += 1;
    }
  }
  return out;
};

const findBatchOr404 = async (organizationId, batchId) => {
  const batch = await ContentBatch.findOne({ where: { id: batchId, organizationId } });
  if (!batch) throw new AppError('Batch not found.', 404, 'NOT_FOUND');
  return batch;
};
const viewOf = async (batch) => {
  const items = await ContentBatchItem.findAll({ where: { batchId: batch.id }, attributes: ['id', 'status', 'needsReview', 'pendingVideoId'] });
  await batch.reload();
  return publicBatch(batch, countsOf(items));
};

// PAUSE: no further post is started. The post being made at this moment finishes (it cannot be called back from the provider, and it is charged like any made post); every post still
// waiting has not been charged anything, because credits are taken when a post starts, not when the batch is requested. Posts already made stay.
const pauseBatch = async (organizationId, userId, batchId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const batch = await findBatchOr404(organizationId, batchId);
  if (batch.status === 'paused') return viewOf(batch);
  if (batch.status !== 'generating') throw new AppError('Only a batch that is being made can be paused.', 409, 'NOT_GENERATING');
  await ContentBatch.update({ status: 'paused' }, { where: { id: batch.id, status: 'generating' } });
  return viewOf(batch);
};

// RESUME: carries on with the posts still waiting (made ones are not made again; failed ones keep their own "Try again").
const resumeBatch = async (organizationId, userId, batchId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const batch = await findBatchOr404(organizationId, batchId);
  if (batch.status === 'generating') return viewOf(batch);
  if (batch.status !== 'paused') throw new AppError('Only a paused batch can be resumed.', 409, 'NOT_PAUSED');
  // one batch at a time per business, the same rule as starting one
  await credits.withLock(organizationId, async (t) => {
    if (await ContentBatch.count({ where: { organizationId, status: 'generating', id: { [Op.ne]: batch.id } }, transaction: t })) {
      throw new AppError('Another batch is being made right now. Pause or wait for it, then resume this one.', 409, 'BATCH_IN_PROGRESS');
    }
    await ContentBatch.update({ status: 'generating', errorMessage: null, runnerToken: null, runnerUntil: null }, { where: { id: batch.id, status: 'paused' }, transaction: t });
  });
  // a post that was claimed when the batch stopped but not finished goes back to the queue
  await ContentBatchItem.update({ status: 'queued', claimedUntil: null }, { where: { batchId: batch.id, status: 'generating', claimedUntil: { [Op.lt]: new Date() } } });
  const items = await ContentBatchItem.findAll({ where: { batchId: batch.id }, attributes: ['id', 'status', 'needsReview', 'pendingVideoId'] });
  if (items.length && !items.some((i) => i.status === 'queued' || i.status === 'generating')) await finalizeBatch(batch.id); // nothing was left to make: it is simply finished
  else startInBackground(batch.id);
  return viewOf(batch);
};

// DELETE: stops the batch and removes it with every post of it that is not scheduled, and the planned days made for those posts. What is already scheduled or published is NOT touched
// (the posts stay in Scheduled / Published and on the Calendar). Pictures, videos and captions already made stay in the Library (they were paid for).
const deleteBatch = async (organizationId, userId, batchId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const batch = await findBatchOr404(organizationId, batchId);
  // stop first, so no further post is started while the rest is removed
  await ContentBatch.update({ status: 'paused' }, { where: { id: batch.id, status: 'generating' } });
  const items = await ContentBatchItem.findAll({ where: { batchId: batch.id }, attributes: ['id', 'calendarEntryId'] });
  const entryIds = items.map((i) => i.calendarEntryId).filter(Boolean);
  const withPosts = entryIds.length ? new Set((await SocialPost.findAll({ where: { organizationId, calendarEntryId: { [Op.in]: entryIds } }, attributes: ['calendarEntryId'] })).map((p) => p.calendarEntryId)) : new Set();
  const removable = entryIds.filter((id) => !withPosts.has(id));
  await sequelize.transaction(async (t) => {
    await ContentBatch.destroy({ where: { id: batch.id, organizationId }, transaction: t }); // its posts go with it (the database removes them)
    if (removable.length) await CalendarEntry.destroy({ where: { id: { [Op.in]: removable }, organizationId }, transaction: t });
  });
  return { deleted: true, id: batch.id, postsRemoved: items.length, plannedDaysRemoved: removable.length, keptBecauseScheduled: withPosts.size };
};

// Posts made by the batches that are waiting for a person: made, with a real picture/video/carousel, not yet scheduled. They are what Content > Drafts shows for batches.
const listReadyItems = async (organizationId, userId) => {
  await assertMembership(organizationId, userId);
  const rows = await ContentBatchItem.findAll({
    where: { organizationId, status: 'ready' },
    include: [
      { model: ContentBatch, as: 'batch', attributes: ['id', 'status'], required: true },
      { model: CalendarEntry, as: 'calendarEntry', attributes: ['id', 'scheduledDate', 'platform', 'format', 'topic', 'bestTime'] },
      { model: Creative, as: 'creative', attributes: ['id', 'imageUrl'] },
      { model: Video, as: 'video', attributes: ['id', 'videoUrl'] },
      { model: Carousel, as: 'carousel', attributes: ['id', 'coverImageUrl'] },
      { model: Caption, as: 'captions', attributes: ['id', 'platform', 'text'] },
    ],
    order: [['createdAt', 'DESC'], ['id', 'ASC']],
    limit: 100,
  });
  return rows.filter((r) => r.creativeId || r.videoId || r.carouselId);
};

const getBatch = async (organizationId, userId, batchId) => {
  await assertMembership(organizationId, userId);
  await settlePendingVideos({ organizationId, batchId }); // so what the screen shows is what the videos are now
  const batch = await ContentBatch.findOne({
    where: { id: batchId, organizationId },
    include: [
      {
        model: ContentBatchItem,
        as: 'items',
        include: [
          { model: CalendarEntry, as: 'calendarEntry' },
          { model: Hook, as: 'hook' },
          { model: Creative, as: 'creative' },
          { model: Video, as: 'video' },
          { model: Video, as: 'pendingVideo', attributes: ['id', 'status', 'videoStyle'] },
          { model: Carousel, as: 'carousel' },
          { model: Caption, as: 'captions' },
        ],
      },
    ],
    order: [['createdAt', 'DESC']],
  });
  if (!batch) throw new AppError('Batch not found.', 404, 'NOT_FOUND');
  const out = publicBatch(batch, countsOf(batch.items || []));
  // a caption that failed its check says why, so the person can fix it right there
  for (const item of out.items || []) for (const c of item.captions || []) {
    if (c.qualityStatus !== 'failed') continue;
    const b = await captionBlock(organizationId, c);
    if (b.blocked) c.qualityReasons = b.reasons;
    else c.qualityStatus = 'needs_review'; // marked failed only because of what sat next to it: nothing is wrong with this caption
  }
  return out;
};

const listBatches = async (organizationId, userId) => {
  await assertMembership(organizationId, userId);
  const batches = await ContentBatch.findAll({ where: { organizationId }, order: [['createdAt', 'DESC']] });
  if (!batches.length) return [];
  const items = await ContentBatchItem.findAll({ where: { batchId: batches.map((b) => b.id) }, attributes: ['batchId', 'status', 'needsReview', 'pendingVideoId'] });
  const byBatch = new Map();
  for (const it of items) { if (!byBatch.has(it.batchId)) byBatch.set(it.batchId, []); byBatch.get(it.batchId).push(it); }
  return batches.map((b) => publicBatch(b, countsOf(byBatch.get(b.id) || [])));
};

const getItemWithContext = async (organizationId, itemId) => {
  const item = await ContentBatchItem.findOne({
    where: { id: itemId, organizationId },
    include: [
      { model: CalendarEntry, as: 'calendarEntry' },
      { model: ContentBatch, as: 'batch' },
    ],
  });
  if (!item) throw new AppError('Content item not found.', 404, 'NOT_FOUND');
  // a post that is waiting or being written is not touched by a second hand
  if (item.status === 'queued' || item.status === 'generating') throw new AppError('This post is still being made. Try again when it has finished.', 409, 'ITEM_BUSY');
  return item;
};

// Explicit, per-piece regeneration - exactly what "regeneration options"
// means: refreshing one part of an already-reviewed post without
// discarding everything else about it.
const regenerateHook = async (organizationId, userId, itemId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const item = await getItemWithContext(organizationId, itemId);
  const entry = item.calendarEntry;

  const generated = await generateHooks(organizationId, userId, entry.topic, entry.pillarName);
  const freshHookData = generated?.[0];
  if (!freshHookData) throw new AppError('Could not generate a new hook.', 502, 'AI_PROVIDER_ERROR');

  const hook = await createHook(organizationId, userId, {
    text: freshHookData.text,
    hookType: freshHookData.type,
    topic: entry.topic,
    pillarName: entry.pillarName,
    source: 'ai_generated',
  });
  await item.update({ hookId: hook.id });
  return item;
};

const regenerateCaptions = async (organizationId, userId, itemId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const item = await getItemWithContext(organizationId, itemId);
  const entry = item.calendarEntry;
  const batch = await ContentBatch.findByPk(item.batchId);

  await Caption.destroy({ where: { contentBatchItemId: item.id } });
  // regenerated copy goes through the same pipeline (context pack, claim guard, quality judge) as the first version
  const hook = item.hookId ? await Hook.findOne({ where: { id: item.hookId, organizationId } }) : null;
  const dna = await dnaForEntry(organizationId, entry.id);
  const loaded = await contentMemory.forOrg(organizationId, { excludeEntryIds: [entry.id] });
  const pack = await buildPack({ organizationId, task: 'social_post', request: { topic: entry.topic, pillarName: entry.pillarName, cta: entry.cta, productName: batch.productName || undefined, platforms: batch.platforms } });
  const first = { hookText: hook ? hook.text : null, captions: await generateCaptions(organizationId, userId, { topic: entry.topic, pillarName: entry.pillarName, hookId: item.hookId, hookText: hook ? hook.text : undefined, platforms: batch.platforms, dna, memoryText: loaded.text, pack }) };
  const reviewed = await reviewPost({ organizationId, userId, pack, entry: { topic: entry.topic, pillar: entry.pillarName, cta: entry.cta, contentConcept: entry.contentConcept }, platforms: batch.platforms, draft: first, memoryText: loaded.text, memory: loaded.memory, lockHook: true, source: 'batch', subjectType: 'batch_item', subjectId: item.id });
  for (const [i, variant] of reviewed.draft.captions.entries()) {
    await createCaption(organizationId, userId, {
      platform: variant.platform,
      topic: entry.topic,
      text: variant.text,
      hashtags: variant.hashtags,
      pillarName: entry.pillarName,
      hookId: item.hookId,
      contentBatchItemId: item.id,
      source: 'ai_generated',
      qualityStatus: reviewed.captionStatuses[i],
      qualityEvaluationId: reviewed.quality.evaluationId,
      generationProvenance: reviewed.provenance,
    });
  }
  return item;
};

const regenerateCreative = async (organizationId, userId, itemId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const item = await getItemWithContext(organizationId, itemId);
  const entry = item.calendarEntry;
  const resolvedProductName = await resolveBestProductForEntry(organizationId, entry, item.batch?.productName);

  try {
    const [creative] = await generateCreative(organizationId, userId, {
      creativeType: 'social_post',
      prompt: `${entry.topic}. ${entry.contentConcept || ''}`.trim(),
      pillarName: entry.pillarName,
      productName: resolvedProductName || undefined,
    }, undefined, postPipeline(entry, entry.pillarName, undefined, undefined, await dnaForEntry(organizationId, entry.id)));
    // a picture that did not come out is said so (and its credits go back), instead of answering "done" with the old picture still in place
    if (creative?.status !== 'completed') throw new AppError(creative?.errorMessage || 'The picture could not be made this time. Nothing was charged; try again.', 502, 'AI_PROVIDER_ERROR');
    await item.update({ creativeId: creative.id, errorMessage: null });
  } catch (err) {
    throw new AppError(
      err.message?.includes('reference image') ? 'No product photos available yet - add a product or upload a creative manually.' : err.message,
      400,
      'VALIDATION_ERROR'
    );
  }
  return item;
};

// Regenerates the video specifically, for items whose plan called for a
// real AI reel rather than a static image - a genuinely different asset
// type, so this is a distinct function rather than overloading
// regenerateCreative above with a video/image branch.
// Regenerates the carousel specifically, for items whose plan called for
// a real multi-slide Carousel rather than a single image or video - the
// third genuinely different asset type, matching the same pattern as
// regenerateCreative/regenerateVideo rather than overloading either.
const regenerateCarousel = async (organizationId, userId, itemId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const item = await getItemWithContext(organizationId, itemId);
  const entry = item.calendarEntry;
  const resolvedProductName = await resolveBestProductForEntry(organizationId, entry, item.batch?.productName);

  try {
    const carousel = await generateCarousel(organizationId, userId, {
      topic: entry.topic,
      pillarName: entry.pillarName,
      productName: resolvedProductName || undefined,
      useProductPhoto: !!resolvedProductName,
      dna: await dnaForEntry(organizationId, entry.id),
    });
    if (carousel?.status !== 'completed') throw new AppError(carousel?.errorMessage || 'Carousel generation did not complete.', 502, 'AI_PROVIDER_ERROR');
    await item.update({ carouselId: carousel.id, errorMessage: null });
  } catch (err) {
    throw new AppError(err.message, 400, 'VALIDATION_ERROR');
  }
  return item;
};

const PENDING_MESSAGE = 'Your video is still being made. It will join this post when it is ready (this page updates by itself), and you are only charged if it is delivered.';
const regenerateVideo = async (organizationId, userId, itemId, { videoStyle, productName } = {}) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const item = await getItemWithContext(organizationId, itemId);
  const entry = item.calendarEntry;
  const existingVideo = item.videoId ? await Video.findByPk(item.videoId) : null;
  const resolvedProductName = await resolveBestProductForEntry(organizationId, entry, productName || item.batch?.productName);

  try {
    const video = await generateReel(organizationId, userId, {
      topic: entry.topic,
      contentConcept: entry.contentConcept,
      videoStyle: videoStyle || existingVideo?.videoStyle,
      productName: resolvedProductName || undefined,
      dna: await dnaForEntry(organizationId, entry.id),
    });
    if (video.status === 'completed') {
      await item.update({ videoId: video.id, errorMessage: null });
    } else if (video.status === 'pending') {
      // the provider is still working (or did not answer in time): the credits stay held until the video is delivered or given up on. The post keeps what it has and waits for this video.
      await item.update({ pendingVideoId: video.id });
      throw new AppError(PENDING_MESSAGE, 409, 'VIDEO_PENDING');
    } else {
      throw new AppError(video.errorMessage || 'Video generation did not complete.', 502, 'AI_PROVIDER_ERROR');
    }
  } catch (err) {
    if (err.code === 'VIDEO_PENDING') throw err;
    throw new AppError(
      err.message?.includes('has no photos') ? 'No product photos available yet - add a product with photos to generate a video.' : err.message,
      400,
      'VALIDATION_ERROR'
    );
  }
  return item;
};

// Converts an item from whichever type it currently is to any of the
// other two - regenerateVideo/regenerateCreative/regenerateCarousel each
// only ever produce a fresh version of the SAME type, none of them can
// turn an item into a genuinely different asset type. Every branch
// clears the other two asset references, preserving the same mutual-
// exclusivity guarantee across all three types.
const VALID_TARGET_TYPES = ['video', 'image', 'carousel'];

const switchContentType = async (organizationId, userId, itemId, { targetType, videoStyle, productName }) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  if (!VALID_TARGET_TYPES.includes(targetType)) {
    throw new AppError('targetType must be "video", "image", or "carousel".', 400, 'VALIDATION_ERROR');
  }
  const item = await getItemWithContext(organizationId, itemId);
  const entry = item.calendarEntry;
  const resolvedProductName = await resolveBestProductForEntry(organizationId, entry, productName || item.batch?.productName);

  if (targetType === 'video') {
    if (!VALID_VIDEO_STYLES_FOR_PLAN.includes(videoStyle)) {
      throw new AppError('A real videoStyle (ugc, cinematic, or voiceover) is required to switch this to a video.', 400, 'VALIDATION_ERROR');
    }
    try {
      const video = await generateReel(organizationId, userId, {
        topic: entry.topic,
        contentConcept: entry.contentConcept,
        videoStyle,
        productName: resolvedProductName || undefined,
        dna: await dnaForEntry(organizationId, entry.id),
      });
      if (video.status === 'pending') { await item.update({ pendingVideoId: video.id }); throw new AppError(PENDING_MESSAGE, 409, 'VIDEO_PENDING'); }
      if (video.status !== 'completed') throw new AppError(video.errorMessage || 'Video generation did not complete.', 502, 'AI_PROVIDER_ERROR');
      await item.update({ videoId: video.id, creativeId: null, carouselId: null, errorMessage: null });
    } catch (err) {
      if (err.code === 'VIDEO_PENDING') throw err;
      throw new AppError(
        err.message?.includes('has no photos') ? 'No product photos available yet - add a product with photos to generate a video.' : err.message,
        400,
        'VALIDATION_ERROR'
      );
    }
  } else if (targetType === 'carousel') {
    try {
      const carousel = await generateCarousel(organizationId, userId, {
        topic: entry.topic,
        pillarName: entry.pillarName,
        productName: resolvedProductName || undefined,
        useProductPhoto: !!resolvedProductName,
      });
      if (carousel?.status !== 'completed') throw new AppError(carousel?.errorMessage || 'Carousel generation did not complete.', 502, 'AI_PROVIDER_ERROR');
      await item.update({ carouselId: carousel.id, creativeId: null, videoId: null, errorMessage: null });
    } catch (err) {
      throw new AppError(err.message, 400, 'VALIDATION_ERROR');
    }
  } else {
    try {
      const [creative] = await generateCreative(organizationId, userId, {
        creativeType: 'social_post',
        prompt: `${entry.topic}. ${entry.contentConcept || ''}`.trim(),
        pillarName: entry.pillarName,
        productName: resolvedProductName || undefined,
      }, undefined, postPipeline(entry, entry.pillarName, undefined, undefined, await dnaForEntry(organizationId, entry.id)));
      if (creative?.status !== 'completed') throw new AppError(creative?.errorMessage || 'Creative generation did not complete.', 502, 'AI_PROVIDER_ERROR');
      await item.update({ creativeId: creative.id, videoId: null, carouselId: null, errorMessage: null });
    } catch (err) {
      throw new AppError(
        err.message?.includes('reference image') ? 'No product photos available yet - add a product with photos to generate an image.' : err.message,
        400,
        'VALIDATION_ERROR'
      );
    }
  }
  return item;
};

const regenerateAudioSuggestion = async (organizationId, userId, itemId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const item = await getItemWithContext(organizationId, itemId);
  const entry = item.calendarEntry;
  const videoPlan = await planVideoDecision(entry.topic, entry.format, entry.contentConcept);
  await item.update({ audioSuggestion: videoPlan.audioSuggestion || item.audioSuggestion });
  return item;
};

// Turns one reviewed, approved item into real, real scheduled posts - one
// per platform the person picks a connected account for, reusing the
// item's own already-generated creative directly rather than asking for
// a fresh upload.
const PAST_GRACE_MS = 60 * 1000; // a minute of slack for a clock a little behind, or a time chosen as "now"
const approveAndSchedule = async (organizationId, userId, itemId, { scheduledAt, accountsByPlatform: accountsChosen } = {}) => {
  const accountsByPlatform = accountsChosen && typeof accountsChosen === 'object' ? accountsChosen : {};
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const item = await ContentBatchItem.findOne({
    where: { id: itemId, organizationId },
    include: [{ model: Caption, as: 'captions' }, { model: CalendarEntry, as: 'calendarEntry' }],
  });
  if (!item) throw new AppError('Content item not found.', 404, 'NOT_FOUND');
  await settlePendingVideos({ organizationId, itemId: item.id });
  await item.reload();
  if (item.status !== 'ready') throw new AppError('This item is not ready to schedule.', 400, 'VALIDATION_ERROR');
  if (item.pendingVideoId) throw new AppError('This post is still waiting for its video. Schedule it when the video is ready (a minute or two).', 409, 'VIDEO_PENDING');

  // When it goes out. Nothing chosen (or only a date) means the day's planned time, read in the business's own time zone, exactly as "Approve & schedule" for the whole batch does.
  // A time that has already passed is refused: an approved post goes out at its time, so a past time would publish it at once.
  const chosen = scheduledAt && !/^\d{4}-\d{2}-\d{2}$/.test(String(scheduledAt)) ? new Date(scheduledAt) : null;
  if (chosen && Number.isNaN(chosen.getTime())) throw new AppError('That is not a valid date and time.', 422, 'VALIDATION_ERROR');
  let when = chosen;
  let zone = null;
  if (!when) {
    const tz = await businessTimezone.resolve(organizationId);
    if (!tz) throw new AppError('Choose your business time zone first (Settings > Workspace > Edit details), so a post planned for 9:00 AM goes out at 9:00 AM where you are. Or pick the exact time yourself.', 422, 'TIMEZONE_REQUIRED');
    const day = (scheduledAt && String(scheduledAt)) || item.calendarEntry?.scheduledDate;
    if (!day) throw new AppError('This post has no planned day. Pick a date and time.', 422, 'VALIDATION_ERROR');
    const { hours, minutes } = parseBestTime(item.calendarEntry?.bestTime);
    when = zonedToUtc(day, hours, minutes, tz.zone); zone = tz.zone;
  }
  if (when.getTime() <= Date.now() - PAST_GRACE_MS) throw new AppError(`That time has already passed${zone ? ` (${formatInZone(when, zone)} in your time zone)` : ''}, and an approved post goes out at its time. Choose a later date and time.`, 422, 'SCHEDULE_IN_PAST');
  scheduledAt = when.toISOString();

  // Copy that promises something the business never said cannot be scheduled until it is edited (editing re-checks it).
  const blocked = [];
  const found = [];
  for (const c of item.captions.filter((x) => x.qualityStatus === 'failed' && accountsByPlatform[x.platform])) {
    const b = await captionBlock(organizationId, c);
    if (b.blocked) { blocked.push(c); found.push({ captionId: c.id, platform: c.platform, reasons: b.reasons }); }
  }
  if (blocked.length) {
    const why = found.map((f) => `${f.platform}: ${f.reasons.join(' ')}`).join(' ');
    throw new AppError(`The ${found.map((f) => f.platform).join(' and ')} caption cannot be scheduled yet. ${why} Edit the caption under "Captions" on this post (Edit), then approve it again.`, 422, 'QUALITY_BLOCKED', { captions: found });
  }

  const createdPosts = [];
  for (const caption of item.captions) {
    const socialAccountId = accountsByPlatform[caption.platform];
    if (!socialAccountId) continue; // person may only want to publish to some of the generated platforms, not all
    const hashtagText = caption.hashtags?.length ? `\n\n${caption.hashtags.map((h) => (h.startsWith('#') ? h : `#${h}`)).join(' ')}` : '';
    // An item has at most one of these at a time (switching content type
    // clears the others), so video and carousel take priority over the
    // plain creative fallback - the exact gap that would have made every
    // generated Reel or Carousel unschedulable.
    const sourceType = item.videoId ? 'video' : item.carouselId ? 'carousel' : item.creativeId ? 'creative' : undefined;
    const sourceId = item.videoId || item.carouselId || item.creativeId || undefined;
    const post = await createPost(organizationId, userId, {
      socialAccountId,
      caption: `${caption.text}${hashtagText}`,
      scheduledAt,
      sourceType,
      sourceId,
      // the link back to the plan: without it a result could never be traced to the hook, carousel or picture that produced it
      calendarEntryId: item.calendarEntryId || undefined,
      // a caption still marked failed here was cleared by the check above (nothing wrong with it itself): it goes out as "needs a read", which the person just did
      qualityStatus: (caption.qualityStatus === 'failed' ? 'needs_review' : caption.qualityStatus) || undefined,
      qualityEvaluationId: caption.qualityEvaluationId || undefined,
      generationProvenance: caption.generationProvenance || undefined,
    });
    // The person pressed "Approve & schedule" on this post after seeing it: that IS the approval, so the post is approved and will go out at its time (a caption that failed the quality
    // check was refused above, and approving re-checks it). Without this the post sat "waiting for approval" and never published.
    createdPosts.push(await approvePost(organizationId, userId, post.id));
  }

  if (!createdPosts.length) {
    // nothing was scheduled: say so and leave the post as it is (it used to be marked scheduled with no post behind it)
    const names = [...new Set(item.captions.map((c) => c.platform))].join(' / ');
    throw new AppError(`Choose which ${names || 'social'} account to post from. Nothing was scheduled. Connect an account in Settings > Connected accounts if you have none.`, 422, 'ACCOUNT_REQUIRED');
  }
  await item.update({ status: 'scheduled' });
  return { item, createdPosts, scheduledAt, timezone: zone };
};

// Parses the AI's free-text "best time to post" suggestion (e.g. "7pm",
// "7:30 AM", "Best time: 9am", "Evening") into real hours/minutes. This
// field was never given a structured format - it's genuine natural
// language - so this deliberately stays permissive about the input and
// always returns something usable rather than throwing, since a single
// unparseable suggestion should never be able to derail scheduling a
// whole day's content.
const DEFAULT_AUTO_SCHEDULE_HOUR = 10; // a safe, universally reasonable mid-morning fallback
const parseBestTime = (bestTime) => {
  if (typeof bestTime !== 'string') return { hours: DEFAULT_AUTO_SCHEDULE_HOUR, minutes: 0 };
  const match = bestTime.match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i);
  if (!match) return { hours: DEFAULT_AUTO_SCHEDULE_HOUR, minutes: 0 };
  let hours = parseInt(match[1], 10);
  const minutes = match[2] ? parseInt(match[2], 10) : 0;
  const meridiem = match[3]?.toLowerCase();
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return { hours: DEFAULT_AUTO_SCHEDULE_HOUR, minutes: 0 };
  if (meridiem === 'pm' && hours < 12) hours += 12;
  if (meridiem === 'am' && hours === 12) hours = 0;
  return { hours, minutes };
};

// The core of the "fully automatic" flow: takes every item in a batch
// that's genuinely ready - not just "status: ready" (which the item
// reaches even when its actual image/video/carousel failed to
// generate), but actually carrying a real, postable asset - and
// schedules it for real, using the calendar entry's own date and the
// AI's suggested best time. Anything that isn't genuinely ready is
// skipped with a clear, specific reason rather than silently dropped
// or allowed to block the rest of the batch - a handful of bad days
// should never cost the person every other day that worked correctly.
const autoScheduleBatch = async (organizationId, userId, batchId, { accountsByPlatform: accountsChosen } = {}) => {
  const accountsByPlatform = accountsChosen && typeof accountsChosen === 'object' ? accountsChosen : {};
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  await settlePendingVideos({ organizationId, batchId }); // a video that finished since the batch was made joins its post before anything is judged
  const batch = await ContentBatch.findOne({
    where: { id: batchId, organizationId },
    include: [
      {
        model: ContentBatchItem,
        as: 'items',
        include: [{ model: CalendarEntry, as: 'calendarEntry' }, { model: Caption, as: 'captions' }],
      },
    ],
  });
  if (!batch) throw new AppError('Batch not found.', 404, 'NOT_FOUND');
  if (batch.status === 'generating') throw new AppError('This batch is still being generated. Schedule it when it has finished.', 409, 'BATCH_NOT_FINISHED');


  // "9:00 AM" means 9:00 AM where the business is, not where the server is. No honest answer (no zone chosen, no ad account zone, a country with several): ask, do not guess.
  const tz = await businessTimezone.resolve(organizationId);
  if (!tz) throw new AppError('Choose your business time zone first (Settings > Business details), so a post planned for 9:00 AM goes out at 9:00 AM where you are.', 422, 'TIMEZONE_REQUIRED');

  const scheduled = [];
  const skipped = [];

  for (const item of batch.items) {
    const hasRealAsset = !!(item.creativeId || item.videoId || item.carouselId);
    const why = (reason) => skipped.push({ itemId: item.id, date: item.calendarEntry?.scheduledDate || null, topic: item.calendarEntry?.topic || null, reason });
    if (item.status === 'scheduled') continue; // already done, e.g. scheduled one by one before
    if (item.pendingVideoId) { why('The video for this day is still being made. Schedule this day when the video is ready (it joins the post by itself).'); continue; }
    if (item.status !== 'ready' || !hasRealAsset) { why(item.errorMessage || 'This day did not finish generating usable content.'); continue; }
    // Scheduling the whole batch at once is for posts that passed their checks. One the quality check could not clear (failed, needs review, or not judged) needs a person to look at it
    // and approve it on its own, so nothing unreviewed goes out because a whole batch was confirmed.
    if (item.needsReview) { why('This post needs your review first. Open it, check it, then approve it on its own.'); continue; }
    try {
      const { hours, minutes } = parseBestTime(item.calendarEntry?.bestTime);
      const scheduledAt = zonedToUtc(item.calendarEntry.scheduledDate, hours, minutes, tz.zone);
      // Scheduling approves the post, and an approved post whose time has passed is published at once. A day that is already over is not sent late (an old batch confirmed days later would
      // otherwise post several stale posts together): the person moves it to a new date first.
      if (scheduledAt.getTime() <= Date.now() + PAST_GRACE_MS) { why(`The planned time for this day (${formatInZone(scheduledAt, tz.zone)}) has already passed. Change the day to a later date, then schedule it.`); continue; }
      const { createdPosts } = await approveAndSchedule(organizationId, userId, item.id, {
        scheduledAt: scheduledAt.toISOString(),
        accountsByPlatform,
      });
      scheduled.push({ itemId: item.id, date: item.calendarEntry?.scheduledDate, postCount: createdPosts.length, scheduledAt: scheduledAt.toISOString(), localTime: formatInZone(scheduledAt, tz.zone), approved: createdPosts.every((p) => p.approvalStatus === 'approved') });
    } catch (err) {
      // A real, specific scheduling failure (e.g. no connected account
      // for that platform) - still shouldn't block the rest of the
      // batch, but the person needs to know exactly which day and why.
      why(err.message || 'Scheduling failed for this day.');
    }
  }

  return { scheduled, skipped, timezone: tz.zone, timezoneSource: tz.source };
};

module.exports = {
  captionProblems,
  captionBlock,
  pauseBatch,
  resumeBatch,
  deleteBatch,
  listReadyItems,
  settlePendingVideos,
  generateBatchItem,
  generateBatch,
  retryItem,
  recoverBatches,
  startInBackground,
  idle,
  runBatch,
  statusFromCounts,
  countsOf,
  getBatch,
  listBatches,
  regenerateHook,
  regenerateCaptions,
  regenerateCreative,
  postPipeline,
  regenerateVideo,
  regenerateCarousel,
  switchContentType,
  regenerateAudioSuggestion,
  approveAndSchedule,
  autoScheduleBatch,
};
