const sharp = require('sharp');
const axios = require('axios');
const { randomFilenameToken } = require('../utils/randomFilename.util');
const { buildDisplayUrl } = require('./privateAsset.service');
const { Creative, BrandProfile, Persona, ContentOpportunity, Product, CreativeBrief } = require('../models');
const { loadBriefPrompt, generateBriefFromConcept } = require('./creativeBrief.service');
const { inspectBase, conformAspect, finishPost } = require('./socialPost/finish');
const { reviewPicture, reinforcement } = require('./socialPost/review');
const { evaluateCreative, retryCodesFor } = require('./qualityJudge/creativeJudge');
const { dHash } = require('./qualityJudge/score');
const { better } = require('./qualityJudge/score');
const qualityStore = require('./qualityJudge/store');
const ai = require('./ai');
const env = require('../config/env');
const { assertMembership } = require('./organizationAccess.service');
const { buildContext } = require('./businessBrain.service');
const contentDnaGuidance = require('./contentDna/guidance');
const contentMemory = require('./contentMemory');
const imageProvider = require('./image');
const storage = require('./storage');
const referencePhotos = require('./referencePhotos.service');
const AppError = require('../errors/AppError');
const assetGate = require('./assetGate.service');
const { buildManifest, referenceBlock, labelFor, EDIT_BASE } = require('./creativeDirection/referenceManifest');
const { resolvePlacement, placementBlock } = require('./creativeDirection/placement');
const { CREATIVE_TYPE_ASPECT_DEFAULTS } = require('../validators/creative.validator');

const EDITOR_ROLES = ['owner', 'admin', 'editor'];
const MAX_REFERENCE_IMAGES = 3;
const CANDIDATE_COUNT = 3;

const CREATIVE_TYPE_GUIDANCE = {
  image: 'A clean, professional standalone image.',
  product_creative: 'A polished product-focused creative suitable for e-commerce or a product page.',
  social_post: 'An eye-catching social media feed post.',
  carousel: 'A cover slide suitable for the first image of a social media carousel.',
  ad_creative: 'A high-converting paid social advertisement creative.',
  thumbnail: 'A bold, high-contrast video thumbnail designed to stand out in a feed.',
  banner: 'A wide web banner suitable for a website header or promotional placement.',
};

const RESERVE_ZONE_SENTENCE = 'Reserve negative space on the left 35% of the frame for typography: keep it calm, low in detail and free of the product. No text in the image.';

const buildImagePrompt = async (organizationId, { creativeType, prompt, productName, creativeBriefId, reserveZone, references = [], placement = null }) => {
  const direction = [placement ? placementBlock(placement.chosen, { textZone: placement.textZone }) : '', referenceBlock(references)].filter(Boolean).join('\n\n');
  // A creative made from a structured brief gets the brief (which already carries brand colours, style and tone), not the plain prompt assembly below.
  if (creativeBriefId) {
    const fromBrief = await loadBriefPrompt(organizationId, creativeBriefId, { creativeType, productName, extraDirection: prompt });
    if (fromBrief) return `${fromBrief}\n\n${direction}`;
    // the brief was deleted since: fall through to the plain prompt rather than failing the regeneration
  }

  const context = await buildContext(organizationId);
  const { brandProfile } = context;

  const parts = [prompt];

  if (brandProfile?.brandColors?.length) {
    parts.push(`Use a color palette consistent with these brand colors: ${brandProfile.brandColors.join(', ')}.`);
  }
  if (brandProfile?.visualStyle) {
    parts.push(`Overall visual style: ${brandProfile.visualStyle}.`);
  }

  if (productName) {
    const product = await Product.findOne({ where: { organizationId, name: productName } });
    if (product?.description) parts.push(`The product being featured: ${product.description}`);
  }

  // What this brand's own published posts show works visually (framing, setting, style, colour). Only the visual side, and only once there is enough evidence; none learned = nothing added.
  const learnedVisuals = contentDnaGuidance.visualSentence(await contentDnaGuidance.forOrg(organizationId).catch(() => null));
  if (learnedVisuals) parts.push(learnedVisuals);

  // What the recent posts already showed, so a new picture does not repeat a scene. Advisory only: a person's own explicit request above still wins. Off or nothing yet = nothing added.
  const recent = await contentMemory.forOrg(organizationId).then((m) => (m.memory.visuals || []).slice(0, 5)).catch(() => []);
  if (recent.length) parts.push(`Recent posts already used these visual concepts, so show a clearly different scene, setting and camera position unless the request above specifically asks for one of them: ${recent.join(' | ')}.`);

  parts.push(CREATIVE_TYPE_GUIDANCE[creativeType]);
  parts.push('Do not add any text, logos, or watermarks (other than what is printed on the real product) - those are added separately.');

  if (reserveZone) parts.push(RESERVE_ZONE_SENTENCE);

  return `${parts.join(' ')}\n\n${direction}`;
};

// Best-effort logo overlay. If anything goes wrong (bad URL, corrupt file,
// unsupported format), fall back to the base image rather than failing the
// whole generation over a compositing issue.
const compositeLogo = async (baseImageBuffer, logoUrl) => {
  try {
    const logoResponse = await axios.get(logoUrl, { responseType: 'arraybuffer', timeout: 8000 });
    const logoBuffer = Buffer.from(logoResponse.data);

    const baseMeta = await sharp(baseImageBuffer).metadata();
    const logoTargetWidth = Math.round(baseMeta.width * 0.15);
    const resizedLogo = await sharp(logoBuffer).resize({ width: logoTargetWidth }).toBuffer();
    const logoMeta = await sharp(resizedLogo).metadata();

    const padding = Math.round(baseMeta.width * 0.03);
    return await sharp(baseImageBuffer)
      .composite([
        {
          input: resizedLogo,
          left: Math.max(0, baseMeta.width - logoMeta.width - padding),
          top: Math.max(0, baseMeta.height - logoMeta.height - padding),
        },
      ])
      .toBuffer();
  } catch (err) {
    console.error('[creativeGeneration] logo compositing failed, using base image without logo:', err.message);
    return baseImageBuffer;
  }
};

const mimeFromUrl = (url) => {
  const ext = url.split('.').pop().toLowerCase().split('?')[0];
  const map = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
  return map[ext] || 'image/jpeg';
};

const fetchAsBuffer = async (url) => {
  try {
    const response = await axios.get(url, { responseType: 'arraybuffer', timeout: 10000 });
    return { buffer: Buffer.from(response.data), mimeType: mimeFromUrl(url) };
  } catch (err) {
    // Deliberately distinct from "no photo at all" - this is a genuinely
    // different, more actionable problem: a photo URL is on record, but
    // it's not actually reachable (wrong storage config, expired/removed
    // upload, local-storage URL that only resolves on the server itself,
    // etc). Conflating the two wastes real time chasing the wrong fix.
    throw new AppError(
      `This product's photo URL isn't reachable (${url}). It may be broken, removed, or a local file URL that only works on the server itself - try re-uploading the photo.`,
      502,
      'IMAGE_FETCH_ERROR'
    );
  }
};

// A saved reference: an uploaded photo (private), or a catalogue photo at its ordinary address.
const readReference = async (organizationId, ref) => (await referencePhotos.read(organizationId, ref)) || fetchAsBuffer(ref);

// Resolves the actual reference images for a NEW generation, from whichever
// source was given. This is the core fix for the original design flaw:
// without a real photo of the real product, generation is refused outright
// rather than falling back to a blind, brand-mismatched hallucination.
const NO_PRODUCT = 'At least one reference image is required — select a product with photos, or upload one directly.';

// Every reference with its ROLE. Uploads without a role are product photos (as before). A style, scene, layout or model upload never replaces the
// product: the selected product's own photos are added as its identity.
const resolveReferenceImages = async (organizationId, { productName, uploadedFiles, roles = [] }) => {
  const uploads = (uploadedFiles || []).slice(0, MAX_REFERENCE_IMAGES).map((f, i) => ({ role: roles[i] || 'product_identity', buffer: f.buffer, mimeType: f.mimetype, upload: f }));
  const product = productName ? await Product.findOne({ where: { organizationId, name: productName } }) : null;
  if (uploads.some((u) => u.role === 'product_identity')) return { items: uploads, sourceProductId: null, product };

  if (!productName) throw new AppError(uploads.length ? 'Add a product photo or select a product: style, scene, layout and model pictures cannot define the product.' : NO_PRODUCT, 400, 'VALIDATION_ERROR');
  if (!product) throw new AppError('Selected product not found.', 404, 'NOT_FOUND');
  if (!product.images?.length) {
    throw new AppError(`"${product.name}" has no photos yet. Add product photos first, or upload a reference image directly for this generation.`, 400, 'VALIDATION_ERROR');
  }
  const photos = await Promise.all(product.images.slice(0, MAX_REFERENCE_IMAGES).map(async (url) => ({
    role: 'product_identity', ...(await fetchAsBuffer(url)), sourceUrl: url, productId: product.id,
  })));
  return { items: [...photos, ...uploads], sourceProductId: product.id, product };
};

// The references a creative was made with. Creatives from before the manifest: their saved pictures are product photos.
const storedReferences = async (creative) => {
  const saved = creative.referenceManifest?.references
    || (creative.referenceImageUrls || []).map((sourceUrl) => ({ role: 'product_identity', sourceUrl, productId: creative.sourceProductId }));
  const items = [];
  const unreadable = [];
  for (const ref of saved) {
    try {
      items.push({ role: ref.role, productId: ref.productId, sourceUrl: ref.sourceUrl, ...(await readReference(creative.organizationId, ref.sourceUrl)) });
    } catch (err) {
      unreadable.push({ role: ref.role, sourceUrl: ref.sourceUrl, mimeType: ref.mimeType, reason: 'The stored file could not be read.' });
    }
  }
  return { items, unreadable };
};

const asInputs = (used) => used.map((e, i) => ({ buffer: e.buffer, mimeType: e.mimeType, label: labelFor(e, i) }));
const identityOf = (used) => used.find((e) => e.role === 'product_identity') || null;

const textZoneFor = (brief, reserveZone) => brief?.visualDirection?.textZone || (reserveZone ? { position: 'left', sizePercent: 35 } : null);

const placementFor = async (organizationId, { requested, creativeType, aspectRatio, prompt, productName, creativeBriefId, reserveZone, used }) => {
  const [product, personas, brief] = await Promise.all([
    productName ? Product.findOne({ where: { organizationId, name: productName } }) : null,
    Persona.findAll({ where: { organizationId }, limit: 3 }),
    creativeBriefId ? CreativeBrief.findOne({ where: { id: creativeBriefId, organizationId } }) : null,
  ]);
  const opportunity = brief?.opportunityId ? await ContentOpportunity.findOne({ where: { id: brief.opportunityId, organizationId } }) : null;
  const textZone = textZoneFor(brief, reserveZone);
  const placement = resolvePlacement(requested, {
    creativeType, aspectRatio, textZone,
    category: [product?.category, productName].filter(Boolean).join(' '),
    objective: [opportunity?.businessObjective, brief?.concept, prompt].filter(Boolean).join(' '),
    audience: [opportunity?.audience, ...personas.map((x) => `${x.name} ${JSON.stringify([x.demographics, x.goals])}`)].filter(Boolean).join(' '),
    request: prompt,
    hasModelReference: used.some((e) => e.role === 'model_identity'),
  });
  return { ...placement, textZone };
};

// One real attempt: calls the image provider, composites the logo (if
// requested) onto a copy, and persists both the pre-logo base image and the
// final image. Storing both matters for revise() below - editing a
// logo'd image as the reference would bake a stale logo into the next
// AI edit, then get a second logo composited on top of that.
const MAX_ATTEMPTS = 2;

// A revision that asks to change one of these drops that reference (never the product).
const CHANGES = {
  model_identity: /\b(change|different|another|new|replace|swap|remove)\b[^.]{0,30}\b(model|person|woman|man|face)\b/i,
  scene: /\b(change|different|another|new|replace|swap|remove)\b[^.]{0,30}\b(background|scene|setting|location)\b/i,
  layout: /\b(change|different|another|new)\b[^.]{0,30}\b(layout|arrangement)\b/i,
};

const putLogo = async (organizationId, buffer, includeLogo) => {
  if (!includeLogo) return buffer;
  const brandProfile = await BrandProfile.findOne({ where: { organizationId } });
  return brandProfile?.logoUrl ? compositeLogo(buffer, buildDisplayUrl(organizationId, brandProfile.logoUrl)) : buffer;
};

// Creatives made the ordinary way: one call, the logo, done (unchanged behaviour).
const runPlainGeneration = async (organizationId, { fullPrompt, aspectRatio, referenceImages, includeLogo, idHint, productName, productReference }) => {
  const baseBuffer = await imageProvider.generateImage({ prompt: fullPrompt, aspectRatio, referenceImages });
  const { url: baseImageUrl } = await storage.saveFile(baseBuffer, { folder: 'creatives', filename: `creative-base-${idHint}-${randomFilenameToken()}.png` });
  const finalBuffer = await putLogo(organizationId, baseBuffer, includeLogo);
  const { url: imageUrl } = await storage.saveFile(finalBuffer, { folder: 'creatives', filename: `creative-${idHint}-${randomFilenameToken()}.png` });
  const quality = await reviewPlain(organizationId, { picture: baseBuffer, reference: productReference, productName });
  return { baseImageUrl, imageUrl, quality, finalBuffer };
};

// The vision review for a picture made without the brief pipeline: one look, no extra image attempts. It never fails the generation.
const reviewPlain = async (organizationId, { picture, reference, productName }) => {
  let review = { status: 'disabled' };
  if (env.socialPost.visionReview) {
    const profile = await BrandProfile.findOne({ where: { organizationId } });
    review = await reviewPicture({
      ai, picture, reference,
      spec: { productName: productName || (reference ? 'the product shown in the reference photo' : null), brand: { colors: profile?.colors || [], visualStyle: profile?.visualStyle || '' } },
    });
  }
  const quality = { attempts: 1, retried: false, notes: [], issues: [], aspect: {}, review: { status: review.status, reason: review.reason || null } };
  if (review.status !== 'ok') return quality;
  quality.review = { status: 'ok', accepted: review.accepted, issues: review.issues, score: review.score };
  if (!review.accepted) quality.issues.push(...review.blocking.map((i) => `review_${i}`), ...(review.score < 3 ? ['review_low_score'] : []));
  if (productName && !reference) quality.issues.push('no_product_reference');
  quality.passed = quality.issues.length === 0;
  return quality;
};

// How bad an attempt is (lower is better): used to keep the best of the attempts when the judge is off.
const penalty = (problems) => problems.blocking * 10 + problems.quality * 5 + problems.busy * 3 + problems.advisory * 2;

// Posts built through the brief pipeline: GENERATE -> look at what came back (shape, calm text zone, vision review) -> draw the headline -> QUALITY JUDGE
// (scores, verdict) -> pass? final : improve (the next attempt's prompt names exactly what scored low) -> generate again. The best attempt is kept.
// With the judge off (QUALITY_JUDGE=false) this is the earlier behaviour: up to two attempts, retried only for concrete problems.
const runOneGeneration = async (organizationId, { fullPrompt, aspectRatio, referenceImages, includeLogo, idHint, finish, productName, productReference }) => {
  if (!finish) return runPlainGeneration(organizationId, { fullPrompt, aspectRatio, referenceImages, includeLogo, idHint, productName, productReference });

  const judging = env.quality.enabled;
  const maxAttempts = judging ? 1 + env.quality.maxImproveRounds : MAX_ATTEMPTS;
  let best = null;
  let problems = [];
  let fatal = [];
  let attempts = 0;
  const history = [];
  while (attempts < maxAttempts) {
    attempts += 1;
    const extra = attempts > 1 ? reinforcement(problems, finish.zone) : '';
    let generated;
    try {
      generated = await imageProvider.generateImage({ prompt: extra ? `${fullPrompt}\n\n${extra}` : fullPrompt, aspectRatio, referenceImages });
    } catch (err) {
      if (best) break; // keep what we have
      throw err;
    }
    const inspected = await inspectBase(generated);
    if (!inspected.ok) { fatal = inspected.issues; problems = inspected.issues; continue; }
    const fitted = await conformAspect(generated, aspectRatio, inspected);
    const done = await finishPost({ baseBuffer: fitted.buffer, aspectRatio, zone: finish.zone, typography: finish.typography, brandColors: finish.brandColors, headline: finish.headline, subline: finish.subline });
    const review = env.socialPost.visionReview && finish.review
      ? await reviewPicture({ ai, picture: fitted.buffer, reference: finish.review.reference, spec: { ...finish.review, textZone: finish.zone, brand: finish.brand } })
      : { status: 'skipped' };

    const busy = done.quality.notes.includes('busy_text_zone');
    const reviewIssues = review.status === 'ok' ? review.issues : [];
    const blockingCount = review.status === 'ok' ? review.blocking.length + (review.score < 3 ? 1 : 0) : 0;
    const counts = {
      blocking: blockingCount,
      quality: done.quality.issues.length,
      busy: busy ? 1 : 0,
      advisory: reviewIssues.filter((i) => !review.blocking.includes(i)).length,
    };

    let sheet = null; let hash = null;
    if (judging) {
      hash = await dHash(fitted.buffer);
      sheet = evaluateCreative({
        review, quality: done.quality, headline: finish.headline, minSide: Math.min(fitted.width, fitted.height),
        hash, recentHashes: finish.recentHashes, productExpected: !!(finish.review && finish.review.productName),
      });
      if (sheet) history.push({ round: attempts - 1, overall: sheet.overall, verdict: sheet.verdict });
    }

    const attempt = { score: penalty(counts), sheet, fitted, done, review, cropped: fitted.cropped, hash, blockingCount };
    const isBetter = !best || (judging && sheet && best.sheet ? better(sheet, best.sheet) : attempt.score < best.score);
    if (isBetter) best = attempt;

    const retryOn = [...(busy ? ['zone_busy'] : []), ...reviewIssues, ...(sheet ? retryCodesFor(sheet) : [])];
    problems = retryOn;
    const clean = judging && sheet ? sheet.passed && !busy && !retryOn.some((c) => c !== 'zone_busy' && review.status === 'ok' && review.blocking.includes(c)) && blockingCount === 0 : !retryOn.length;
    if (clean) break;
  }
  if (!best) {
    throw new AppError(`The generated image did not pass the quality check (${fatal.join(', ') || 'unknown'}). Please try again.`, 502, 'IMAGE_QUALITY_ERROR');
  }

  const { url: baseImageUrl } = await storage.saveFile(best.fitted.buffer, { folder: 'creatives', filename: `creative-base-${idHint}-${randomFilenameToken()}.png` });
  const quality = { ...best.done.quality, attempts, retried: attempts > 1 };
  quality.aspect.cropped = best.cropped;
  const r = best.review;
  quality.review = r.status === 'ok' ? { status: 'ok', accepted: r.accepted, issues: r.issues, score: r.score } : { status: r.status, reason: r.reason || null };
  if (r.status === 'ok' && !r.accepted) {
    quality.passed = false;
    for (const i of r.blocking) quality.issues.push(`review_${i}`);
    if (r.score < 3) quality.issues.push('review_low_score');
  }
  if (best.sheet) {
    // the judge's verdict: anything short of "acceptable" after the improvement rounds is a post that did not pass
    quality.hash = best.hash;
    quality.judge = qualityStore.summary(best.sheet, history);
    quality.judge.metrics = best.sheet.metrics;
    if (!best.sheet.passed) { quality.passed = false; quality.issues.push(`judge_${best.sheet.verdict}`); }
  }
  const finalBuffer = await putLogo(organizationId, best.done.buffer, includeLogo);
  const { url: imageUrl } = await storage.saveFile(finalBuffer, { folder: 'creatives', filename: `creative-${idHint}-${randomFilenameToken()}.png` });
  return { baseImageUrl, imageUrl, quality, sheet: best.sheet, history, finalBuffer };
};

// What typography/layout and the quality check need for a creative made through the brief pipeline (it has an `overlay`). Null for every other creative.
// The pictures of this business's most recent pipeline creatives, as stored hashes: what a new picture is compared with for visual differentiation.
// Candidates and regenerations of the SAME post (same prompt) are siblings, not repeats, so they are left out of the comparison.
const recentHashes = async (organizationId, { id, prompt }) => {
  const rows = await Creative.findAll({ where: { organizationId, status: 'completed' }, attributes: ['id', 'prompt', 'quality'], order: [['id', 'DESC']], limit: 30 });
  return rows.filter((c) => c.id !== id && c.prompt !== prompt && c.quality && c.quality.hash).slice(0, 12).map((c) => c.quality.hash);
};

const DEFAULT_ZONE = { position: 'left', sizePercent: 35 };
const finishSpecFor = async (organizationId, creative, { referenceImage } = {}) => {
  if (!creative.overlay) return null;
  const brief = creative.creativeBriefId ? await CreativeBrief.findOne({ where: { id: creative.creativeBriefId, organizationId } }) : null;
  const product = creative.productName ? await Product.findOne({ where: { organizationId, name: creative.productName } }) : null;
  return {
    zone: brief?.visualDirection?.textZone || DEFAULT_ZONE,
    typography: brief?.typography || {},
    brandColors: brief?.brand?.colors || [],
    brand: { colors: brief?.brand?.colors || [], visualStyle: brief?.brand?.visualStyle || '' },
    recentHashes: await recentHashes(organizationId, { id: creative.id, prompt: creative.prompt }),
    headline: creative.overlay.headline || '',
    subline: creative.overlay.subline || '',
    review: {
      scene: brief?.visualDirection?.scene || '', concept: brief?.concept || '',
      productName: creative.productName || null, productDescription: product?.description || null,
      reference: referenceImage || null,
    },
  };
};

// Generates CANDIDATE_COUNT independent attempts from the same brief, for
// the user to pick between - run sequentially (not Promise.all) to avoid
// tripping a per-minute rate limit with near-simultaneous calls.
//
// `options` is for server-side callers only (never taken from a request body):
//   composeBrief: true      write a creative brief from `concept` first (topic -> concept -> brief -> visual concept), and use it for the image
//   concept: {topic, contentConcept, hook, pillarName}
//   overlay: {headline, subline}   real text drawn over the picture in the brief's reserved text zone, then quality-checked (a missing subline is taken from
//                                   the brief's grounded supporting line)
//   candidates: n           how many candidates to make at most (default 3)
//   stopWhenPassed: true    stop at the first candidate that passed every check (the batch builder only uses one, so it need not pay for three)
const generateCreative = async (organizationId, userId, data, uploadedFiles, options = {}) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);

  const { creativeType, prompt, productName, pillarName, includeLogo } = data;
  const aspectRatio = data.aspectRatio || CREATIVE_TYPE_ASPECT_DEFAULTS[creativeType];
  const includeLogoBool = includeLogo !== false;

  let creativeBriefId = null;
  if (data.creativeBriefId) {
    // must be a brief of THIS workspace; checked before any record is created
    const brief = await CreativeBrief.findOne({ where: { id: Number(data.creativeBriefId), organizationId } });
    if (!brief) throw new AppError('Creative brief not found.', 404, 'NOT_FOUND');
    creativeBriefId = brief.id;
  }

  // topic + concept -> creative brief -> visual concept. A brief that cannot be written costs the brief, never the post: the plain prompt is used instead,
  // with the text zone still reserved so the headline has somewhere calm to go.
  let briefFallback = false;
  if (options.composeBrief && !creativeBriefId) {
    try {
      const composed = await generateBriefFromConcept(organizationId, userId, {
        ...(options.concept || { topic: prompt }), creativeType, aspectRatio, productName,
      });
      creativeBriefId = composed.id;
    } catch (err) {
      console.error('[creativeGeneration] creative brief unavailable, using the plain prompt:', err.message);
      briefFallback = true;
    }
  }
  let briefSubline = '';
  if (options.composeBrief && creativeBriefId) {
    const row = await CreativeBrief.findOne({ where: { id: creativeBriefId, organizationId } });
    briefSubline = row?.subline || '';
  }
  const overlay = options.composeBrief
    ? {
      headline: String((options.overlay && options.overlay.headline) || '').slice(0, 200),
      subline: String((options.overlay && options.overlay.subline) || briefSubline || '').slice(0, 300),
      briefFallback,
    }
    : null;

  // Resolve references BEFORE creating any record - a request with no real
  // product photo available shouldn't even show up as a "failed" attempt,
  // since it never reached the point of asking the AI for anything.
  const { items, sourceProductId } = await resolveReferenceImages(organizationId, { productName, uploadedFiles, roles: typeof data.referenceRoles === 'string' && data.referenceRoles ? data.referenceRoles.split(',').map((r) => r.trim()) : data.referenceRoles || [] });

  for (const [i, item] of items.entries()) {
    if (!item.upload) continue;
    item.sourceUrl = await referencePhotos.save(organizationId, item.upload.buffer, item.upload.mimetype, i);
  }
  // product photos only: this is what reviews compare against
  const referenceImageUrls = items.filter((x) => x.role === 'product_identity').map((x) => x.sourceUrl);
  const { used, manifest } = buildManifest(items, { limit: MAX_REFERENCE_IMAGES });
  const referenceImages = asInputs(used);
  const productReference = identityOf(used);
  const reserveZone = !!overlay && !creativeBriefId;
  const placement = await placementFor(organizationId, { requested: data.placement, creativeType, aspectRatio, prompt, productName, creativeBriefId, reserveZone, used });
  const referenceManifest = { references: manifest, placement: { requested: placement.requested, chosen: placement.chosen, reasons: placement.reasons } };

  const fullPrompt = await buildImagePrompt(organizationId, { creativeType, prompt, productName, creativeBriefId, reserveZone, references: used, placement });
  const finish = overlay ? await finishSpecFor(organizationId, { overlay, creativeBriefId, productName, prompt }, { referenceImage: productReference }) : null;
  const wanted = Math.max(1, Math.min(CANDIDATE_COUNT, Number(options.candidates) || CANDIDATE_COUNT));

  const candidates = [];
  for (let i = 0; i < wanted; i++) {
    const creative = await Creative.create({
      organizationId,
      creativeType,
      prompt,
      aspectRatio,
      productName: productName || null,
      pillarName: pillarName || null,
      includeLogo: includeLogoBool,
      referenceImageUrls,
      sourceProductId,
      referenceManifest,
      placement: placement.requested,
      creativeBriefId,
      overlay,
      status: 'pending',
    });

    try {
      const { baseImageUrl, imageUrl, quality, sheet, history, finalBuffer } = await runOneGeneration(organizationId, {
        fullPrompt,
        aspectRatio,
        referenceImages,
        includeLogo: includeLogoBool,
        idHint: creative.id,
        finish,
        productName,
        productReference,
      });
      await creative.update({ status: 'completed', baseImageUrl, imageUrl, quality });
      await assetGate.record(organizationId, assetGate.creativeItem(creative), finalBuffer);
      await qualityStore.record({ organizationId, subjectType: 'creative', subjectId: creative.id, kind: 'creative', sheet, history });
    } catch (err) {
      console.error(`[creativeGeneration] candidate ${i + 1}/${wanted} failed:`, err);
      await creative.update({ status: 'failed', errorMessage: err.message || 'Unknown error' });
    }

    candidates.push(creative);
    if (options.stopWhenPassed && creative.status === 'completed' && (!finish || !creative.quality || creative.quality.passed !== false)) break;
  }

  // somebody deleted one of these while the others were still being made: their shared photos went with it, and the ones that are left need them
  const left = await Creative.count({ where: { id: candidates.map((c) => c.id) } });
  if (left && left < candidates.length) for (const item of items) if (item.upload) await referencePhotos.putBack(organizationId, item.sourceUrl, item.upload.buffer);

  // best first: passed the quality check, then completed with remarks, then failed (a stable sort, so ordinary creatives keep their order)
  const rank = (c) => (c.status !== 'completed' ? 2 : c.quality && c.quality.passed === false ? 1 : 0);
  return candidates.map((c, i) => ({ c, i })).sort((x, y) => rank(x.c) - rank(y.c) || x.i - y.i).map((x) => x.c);
};

// Same original brief (prompt + original reference photo/product), a fresh
// attempt - replaces this candidate's image rather than creating a new row,
// since the user is iterating on "this one", not accumulating more options.
const regenerateCreative = async (organizationId, userId, creativeId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);

  const creative = await Creative.findOne({ where: { id: creativeId, organizationId } });
  if (!creative) throw new AppError('Creative not found.', 404, 'NOT_FOUND');
  if (!creative.referenceImageUrls?.length) {
    throw new AppError('No reference images recorded for this creative — cannot regenerate.', 400, 'VALIDATION_ERROR');
  }

  await creative.update({ status: 'pending', errorMessage: null });

  try {
    const { items, unreadable } = await storedReferences(creative);
    const { used, manifest } = buildManifest(items, { limit: MAX_REFERENCE_IMAGES, excluded: unreadable });
    const productReference = identityOf(used);
    if (!productReference) throw new AppError('The original product photo could not be read, so this was not regenerated.', 502, 'IMAGE_FETCH_ERROR');
    const referenceImages = asInputs(used);
    const reserveZone = !!creative.overlay && !creative.creativeBriefId;
    const placement = await placementFor(organizationId, {
      requested: creative.placement, creativeType: creative.creativeType, aspectRatio: creative.aspectRatio, prompt: creative.prompt,
      productName: creative.productName, creativeBriefId: creative.creativeBriefId, reserveZone, used,
    });
    await creative.update({ referenceManifest: { references: manifest, placement: { requested: placement.requested, chosen: placement.chosen, reasons: placement.reasons } } });
    const fullPrompt = await buildImagePrompt(organizationId, {
      creativeType: creative.creativeType,
      prompt: creative.prompt,
      productName: creative.productName,
      creativeBriefId: creative.creativeBriefId,
      reserveZone,
      references: used,
      placement,
    });

    const { baseImageUrl, imageUrl, quality, sheet, history, finalBuffer } = await runOneGeneration(organizationId, {
      fullPrompt,
      aspectRatio: creative.aspectRatio,
      referenceImages,
      includeLogo: creative.includeLogo,
      idHint: creative.id,
      finish: await finishSpecFor(organizationId, creative, { referenceImage: productReference }),
      productName: creative.productName,
      productReference,
    });

    await creative.update({ status: 'completed', baseImageUrl, imageUrl, quality, reviewed: false });
    await assetGate.record(organizationId, assetGate.creativeItem(creative), finalBuffer);
    await qualityStore.record({ organizationId, subjectType: 'creative', subjectId: creative.id, kind: 'creative', sheet, history });
    return creative;
  } catch (err) {
    console.error('[creativeGeneration] regenerate failed:', err);
    await creative.update({ status: 'failed', errorMessage: err.message || 'Unknown error' });
    return creative;
  }
};

// Edits THIS SPECIFIC image based on a free-text instruction (e.g. "move
// the logo to top-left", "make the background blue") - uses the pre-logo
// base image as the reference, so successive revisions don't compound
// logos, then re-composites fresh afterward.
const reviseCreative = async (organizationId, userId, creativeId, instruction) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);

  const creative = await Creative.findOne({ where: { id: creativeId, organizationId } });
  if (!creative) throw new AppError('Creative not found.', 404, 'NOT_FOUND');

  const referenceUrl = creative.baseImageUrl || creative.imageUrl;
  if (!referenceUrl) {
    throw new AppError('This creative has no image yet to revise.', 400, 'VALIDATION_ERROR');
  }

  await creative.update({ status: 'pending', errorMessage: null });

  try {
    const referenceImage = await fetchAsBuffer(referenceUrl);
    // the ORIGINAL references go with the picture being edited, so the product does not drift
    const { items, unreadable } = await storedReferences(creative);
    const dropped = items.filter((x) => CHANGES[x.role]?.test(instruction));
    const { used, manifest } = buildManifest(
      [{ role: EDIT_BASE, sourceUrl: referenceUrl, ...referenceImage }, ...items.filter((x) => !dropped.includes(x))],
      { limit: MAX_REFERENCE_IMAGES, excluded: [...unreadable, ...dropped.map((x) => ({ ...x, buffer: undefined, reason: 'Your instruction asks to change what this picture defines.' }))] }
    );
    const original = identityOf(used);
    const fullPrompt = `Edit the IMAGE TO EDIT as follows: ${instruction}\nChange only what is asked and keep everything else.\n\n${referenceBlock(used)}`;
    await creative.update({ referenceManifest: { ...(creative.referenceManifest || { references: manifest.filter((m) => m.role !== EDIT_BASE) }), lastRevision: { references: manifest } } });

    const { baseImageUrl, imageUrl, quality, sheet, history, finalBuffer } = await runOneGeneration(organizationId, {
      fullPrompt,
      aspectRatio: creative.aspectRatio,
      referenceImages: asInputs(used),
      includeLogo: creative.includeLogo,
      idHint: creative.id,
      finish: await finishSpecFor(organizationId, creative, { referenceImage: original }),
      productName: creative.productName,
      productReference: original,
    });

    // without the original product photo nothing could be compared: a person has to look
    if (!original && quality?.review?.status === 'ok') Object.assign(quality, { passed: false, issues: [...(quality.issues || []), 'no_product_reference'] });

    await creative.update({
      status: 'completed',
      baseImageUrl,
      imageUrl,
      quality,
      revisionInstruction: instruction,
      reviewed: false,
    });
    await assetGate.record(organizationId, assetGate.creativeItem(creative), finalBuffer);
    await qualityStore.record({ organizationId, subjectType: 'creative', subjectId: creative.id, kind: 'creative', sheet, history });
    return creative;
  } catch (err) {
    console.error('[creativeGeneration] revise failed:', err);
    await creative.update({ status: 'failed', errorMessage: err.message || 'Unknown error' });
    return creative;
  }
};

const markReviewed = async (organizationId, userId, creativeId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const creative = await Creative.findOne({ where: { id: creativeId, organizationId } });
  if (!creative) throw new AppError('Creative not found.', 404, 'NOT_FOUND');
  await creative.update({ reviewed: true });
  return creative;
};

const listCreatives = async (organizationId, userId) => {
  await assertMembership(organizationId, userId);
  return Creative.findAll({ where: { organizationId }, order: [['createdAt', 'DESC']] });
};

const deleteCreative = async (organizationId, userId, creativeId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const creative = await Creative.findOne({ where: { id: creativeId, organizationId } });
  if (!creative) throw new AppError('Creative not found.', 404, 'NOT_FOUND');
  await creative.destroy();
  await referencePhotos.removeUnused(organizationId, creative);
};

// Converts the stored (always-PNG) image to the requested downloadable
// format on the fly - PNG stays lossless by just passing through, JPG is a
// real re-encode via sharp.
const downloadCreative = async (organizationId, userId, creativeId, format) => {
  await assertMembership(organizationId, userId);
  const creative = await Creative.findOne({ where: { id: creativeId, organizationId } });
  if (!creative) throw new AppError('Creative not found.', 404, 'NOT_FOUND');
  if (!creative.imageUrl) throw new AppError('This creative has no image to download.', 400, 'VALIDATION_ERROR');

  const { buffer } = await fetchAsBuffer(creative.imageUrl);

  if (format === 'jpg') {
    const jpgBuffer = await sharp(buffer).flatten({ background: '#ffffff' }).jpeg({ quality: 92 }).toBuffer();
    return { buffer: jpgBuffer, mimeType: 'image/jpeg', extension: 'jpg' };
  }
  return { buffer, mimeType: 'image/png', extension: 'png' };
};

module.exports = {
  generateCreative,
  buildImagePrompt, // exported so tests can read exactly what the image model is sent
  regenerateCreative,
  reviseCreative,
  markReviewed,
  listCreatives,
  deleteCreative,
  downloadCreative,
  compositeLogo,
  readReference,
  fetchAsBuffer,
};
