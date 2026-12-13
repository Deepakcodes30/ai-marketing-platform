const { Op } = require('sequelize');
const credits = require('./credit.service');
const { ContentBatch, ContentBatchItem, CalendarEntry, Hook, Caption, Creative, Video, Carousel, Product } = require('../models');
const { assertMembership } = require('./organizationAccess.service');
const { generateCalendarEntries } = require('./calendarGeneration.service');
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
const { createPost } = require('./socialPost.service');
const { recordApplications } = require('./learning.service');
const { parseAiJson } = require('../utils/parseAiJson.util');
const aiProvider = require('./ai');
const AppError = require('../errors/AppError');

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
  // the batch builder uses one creative per post: stop at the first that passes every check instead of always making three
  candidates: 3,
  stopWhenPassed: true,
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

const generateBatchItem = async (organizationId, userId, batchId, entry, platforms, productName, availableProducts = [], reelState = { made: 0 }) => {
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

  const item = await ContentBatchItem.create({
    batchId,
    organizationId,
    calendarEntryId: calendarEntry.id,
    status: 'generating',
  });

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
    for (const variant of judged.draft.captions) {
      await createCaption(organizationId, userId, {
        platform: variant.platform,
        topic: entry.topic,
        text: variant.text,
        hashtags: variant.hashtags,
        pillarName: entry.pillar,
        hookId: hook.id,
        contentBatchItemId: item.id,
        source: 'ai_generated',
        qualityStatus: reviewed.quality.status,
        qualityEvaluationId: reviewed.quality.evaluationId,
        generationProvenance: reviewed.provenance,
      });
    }
    const q = reviewed.quality;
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
          else if (video.status === 'pending') creativeNote = 'The video is still being rendered. It will appear in your Videos library when ready, and is only charged if delivered.';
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
      carouselId,
      audioSuggestion: videoPlan.audioSuggestion,
      status: 'ready',
      errorMessage: [creativeNote, qualityNote].filter(Boolean).join(' ') || null,
    });
  } catch (err) {
    console.error(`[contentBatch] item generation failed for calendar entry ${calendarEntry.id}:`, err.message);
    await item.update({ status: 'failed', errorMessage: err.message });
  }

  return item;
};

// The actual one-click flow: pick a count and platforms, get back N
// complete, ready-to-review posts. Reuses Content Calendar's real
// topic-planning prompt for the day-by-day plan, then orchestrates a
// real hook, real per-platform captions, and a real generated creative
// for each one - each item's generation failing independently, matching
// the resilience pattern used throughout this platform's batch operations.
const generateBatch = async (organizationId, userId, { count, platforms, startDate, productName }) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const requestedCount = Math.min(Math.max(Number(count) || 1, 1), MAX_COUNT);
  const requestedPlatforms = platforms?.length ? platforms : ['instagram', 'facebook'];

  const batch = await ContentBatch.create({
    organizationId,
    createdByUserId: userId,
    requestedCount,
    platforms: requestedPlatforms,
    startDate,
    productName: productName || null,
    status: 'generating',
  });

  let entries;
  try {
    entries = await generateCalendarEntries(organizationId, userId, startDate, requestedCount);
  } catch (err) {
    await batch.update({ status: 'failed' });
    throw err;
  }

  // Fetched once, not per-entry - only actually consulted by
  // generateBatchItem when no single product was forced for the whole
  // batch, but cheap enough to just always resolve upfront.
  const availableProducts = await Product.findAll({
    where: { organizationId },
    attributes: ['name', 'category', 'usp', 'targetAudience', 'images'],
  }).then((products) => products.filter((p) => p.images?.length > 0));

  const reelState = { made: 0 }; // real videos made so far in THIS batch
  for (const entry of entries) {
    await generateBatchItem(organizationId, userId, batch.id, entry, requestedPlatforms, productName, availableProducts, reelState);
  }

  await batch.update({ status: 'ready' });
  return batch;
};

const getBatch = async (organizationId, userId, batchId) => {
  await assertMembership(organizationId, userId);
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
          { model: Carousel, as: 'carousel' },
          { model: Caption, as: 'captions' },
        ],
      },
    ],
    order: [['createdAt', 'DESC']],
  });
  if (!batch) throw new AppError('Batch not found.', 404, 'NOT_FOUND');
  return batch;
};

const listBatches = async (organizationId, userId) => {
  await assertMembership(organizationId, userId);
  return ContentBatch.findAll({ where: { organizationId }, order: [['createdAt', 'DESC']] });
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
  for (const variant of reviewed.draft.captions) {
    await createCaption(organizationId, userId, {
      platform: variant.platform,
      topic: entry.topic,
      text: variant.text,
      hashtags: variant.hashtags,
      pillarName: entry.pillarName,
      hookId: item.hookId,
      contentBatchItemId: item.id,
      source: 'ai_generated',
      qualityStatus: reviewed.quality.status,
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
    if (creative?.status === 'completed') await item.update({ creativeId: creative.id, errorMessage: null });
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
      // the provider is still working (or did not answer in time): the credits stay held until the video is delivered or given up on
      throw new AppError('Your video is still being rendered. It will appear in your Videos library when it is ready, and you are only charged if it is delivered.', 409, 'VIDEO_PENDING');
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
      if (video.status === 'pending') throw new AppError('Your video is still being rendered. It will appear in your Videos library when it is ready, and you are only charged if it is delivered.', 409, 'VIDEO_PENDING');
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
const approveAndSchedule = async (organizationId, userId, itemId, { scheduledAt, accountsByPlatform }) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const item = await ContentBatchItem.findOne({
    where: { id: itemId, organizationId },
    include: [{ model: Caption, as: 'captions' }],
  });
  if (!item) throw new AppError('Content item not found.', 404, 'NOT_FOUND');
  if (item.status !== 'ready') throw new AppError('This item is not ready to schedule.', 400, 'VALIDATION_ERROR');

  // Copy that promises something the business never said cannot be scheduled until it is edited (editing re-checks it).
  const blocked = item.captions.filter((c) => c.qualityStatus === 'failed' && accountsByPlatform[c.platform]);
  if (blocked.length) {
    throw new AppError(`The ${blocked.map((c) => c.platform).join(' and ')} caption did not pass the quality check, so it cannot be scheduled yet. Edit the text, or write your own, and try again.`, 422, 'QUALITY_BLOCKED');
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
      qualityStatus: caption.qualityStatus || undefined,
      qualityEvaluationId: caption.qualityEvaluationId || undefined,
      generationProvenance: caption.generationProvenance || undefined,
    });
    createdPosts.push(post);
  }

  await item.update({ status: 'scheduled' });
  return { item, createdPosts };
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
const autoScheduleBatch = async (organizationId, userId, batchId, { accountsByPlatform }) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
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

  const scheduled = [];
  const skipped = [];

  for (const item of batch.items) {
    const hasRealAsset = !!(item.creativeId || item.videoId || item.carouselId);
    if (item.status !== 'ready' || !hasRealAsset) {
      skipped.push({
        itemId: item.id,
        date: item.calendarEntry?.scheduledDate || null,
        topic: item.calendarEntry?.topic || null,
        reason: item.errorMessage || 'This day did not finish generating usable content.',
      });
      continue;
    }
    try {
      const { hours, minutes } = parseBestTime(item.calendarEntry?.bestTime);
      const scheduledAt = new Date(item.calendarEntry.scheduledDate);
      scheduledAt.setHours(hours, minutes, 0, 0);
      const { createdPosts } = await approveAndSchedule(organizationId, userId, item.id, {
        scheduledAt: scheduledAt.toISOString(),
        accountsByPlatform,
      });
      scheduled.push({ itemId: item.id, date: item.calendarEntry?.scheduledDate, postCount: createdPosts.length });
    } catch (err) {
      // A real, specific scheduling failure (e.g. no connected account
      // for that platform) - still shouldn't block the rest of the
      // batch, but the person needs to know exactly which day and why.
      skipped.push({
        itemId: item.id,
        date: item.calendarEntry?.scheduledDate || null,
        topic: item.calendarEntry?.topic || null,
        reason: err.message || 'Scheduling failed for this day.',
      });
    }
  }

  return { scheduled, skipped };
};

module.exports = {
  generateBatchItem,
  generateBatch,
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
