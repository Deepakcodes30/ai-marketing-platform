// Carousel engine v2.
//
// A carousel is ONE story over several frames. The AI plans the whole story at once (concept, format, visual theme, one shared design system, and per frame a
// role, the words, what it shows, a layout and a hand-off to the next frame); carousel/storyPlan.js refuses any plan the renderer could not draw faithfully
// (and asks the model once more with a fixed description of what was wrong); carousel/render.js draws every frame from that one plan.
//
// Every carousel is built as one of ten ARCHETYPES (editorial, educational, product-led, comparison, storytelling, data, contrarian, before/after, list, founder
// POV), chosen by the Content Opportunity Engine, so carousels are not one template repeated. Archetypes that call for it get a generated BACKDROP: one picture
// for the whole carousel, sliced into slides (carousel/master.js), so the visual continues from slide to slide. If the picture cannot be made the carousel is
// drawn with the shared graphics instead and the plan says so. Text is never part of the generated picture.
//
// What other code depends on is unchanged: `coverImageUrl` is the first frame (the hook), `slides` are the frames after it with the call to action last
// (`isCta`), and `coverHeadline`/`cta` are still filled. Social posts and the batch pipeline read those.
const contentDnaGuidance = require('./contentDna/guidance');
const aiLog = require('../utils/aiLog.util');
const { randomFilenameToken } = require('../utils/randomFilename.util');
const { buildDisplayUrl } = require('./privateAsset.service');
const { Carousel, Product, ContentOpportunity, BrandProfile } = require('../models');
const { assertMembership } = require('./organizationAccess.service');
const { buildPack, GROUNDING_RULE } = require('./contextPack.service');
const { compositeLogo, fetchAsBuffer, readReference } = require('./creativeGeneration.service');
const referencePhotos = require('./referencePhotos.service');
const assetGate = require('./assetGate.service');
const { reviewPicture } = require('./socialPost/review');
const { parseAiJson } = require('../utils/parseAiJson.util');
const aiProvider = require('./ai');
const storage = require('./storage');
const AppError = require('../errors/AppError');
const env = require('../config/env');
const sharp = require('sharp');
const storyboardSignature = require('./carousel/storyboardSignature');
const slideImages = require('./carousel/slideImages');
const composite = require('./carousel/composite');
const imageProvider = require('./image');
const { buildSystemPrompt, REJECTION_TEXT, validateStoryPlan } = require('./carousel/storyPlan');
const { renderCarousel } = require('./carousel/render');
const { ARCHETYPES, normalizeArchetype } = require('./carousel/archetypes');
const master = require('./carousel/master');
const { judgeContent } = require('./qualityJudge/contentJudge');
const { loadRecent } = require('./antiGeneric/recent');
const { forOrg } = require('./contentMemory');
const { judgeCarouselVisual } = require('./qualityJudge/creativeJudge');
const { runQualityLoop } = require('./qualityJudge/loop');
const { improvementNotes, better } = require('./qualityJudge/score');
const qualityStore = require('./qualityJudge/store');
const { checkClaims } = require('./qualityJudge/claims');
const aiService = require('./ai');

const EDITOR_ROLES = ['owner', 'admin', 'editor'];
const MAX_ATTEMPTS = 2;

const cleanLine = (s, max) => (typeof s === 'string' ? s.replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '');

const describeOpportunity = (o) => [
  `Content type: ${o.contentType}`, `Audience: ${o.audience}`, `Pain point: ${o.painPoint}`, `Insight: ${o.insight}`,
  `Angle: ${o.angle}`, `Desired emotion: ${o.desiredEmotion}`, `Business objective: ${o.businessObjective}`,
].join('\n');

// Asks for the story plan; one more attempt if the first answer could not be used. The second prompt carries a fixed sentence about what was wrong, never
// anything the model wrote.
const planStory = async ({ topic, contextText, opportunity, photoAvailable, brandColors, archetype, feedback, memoryText }) => {
  const groundingText = [contextText, topic, opportunity ? describeOpportunity(opportunity) : ''].join('\n');
  const system = `${buildSystemPrompt({ archetype })}\n\n${GROUNDING_RULE}`;
  const base = [
    `Topic: ${topic}`,
    photoAvailable ? 'A real product photo IS available: the photo layouts may be used.' : 'No product photo is available: do NOT use the photo layouts.',
    opportunity ? `--- CONTENT OPPORTUNITY (data) ---\n${describeOpportunity(opportunity)}` : '',
    `--- BUSINESS CONTEXT (data) ---\n${contextText}`,
    memoryText || '',
    feedback && feedback.length ? `--- EDITOR'S NOTES ON YOUR PREVIOUS PLAN (apply them; keep what already works) ---\n${feedback.map((f) => `- ${f}`).join('\n')}` : '',
  ].filter(Boolean).join('\n\n');

  let lastError = null;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    const prompt = lastError ? `${base}\n\nYour previous answer was rejected. ${REJECTION_TEXT[lastError] || 'It was not usable.'} Plan the carousel again and fix this.` : base;

    let raw;
    try {
      raw = await aiProvider.generateText({ json: true, jsonRetry: false, system, prompt, maxTokens: 6000 });
    } catch (err) {
      aiLog.failure({ operation: 'carouselGeneration', kind: 'incomplete', detail: 'provider call failed' });
      throw new AppError('Could not generate carousel content right now. Please try again.', 502, 'AI_PROVIDER_ERROR');
    }

    const parsed = parseAiJson(raw);
    if (!parsed) {
      lastError = 'not_an_object';
      aiLog.failure({ operation: 'carouselGeneration', kind: 'parse_failure', raw, detail: `attempt ${attempt}` });
      continue;
    }
    const checked = validateStoryPlan(parsed, { brandColors, archetype, photoAvailable, groundingText });
    if (checked.error) {
      lastError = checked.error;
      aiLog.failure({ operation: 'carouselGeneration', kind: 'invalid_shape', raw, detail: `attempt ${attempt}: ${checked.error}` });
      continue;
    }
    return checked.plan;
  }
  throw new AppError('Could not build a usable carousel from the generated plan. Please try again.', 502, 'AI_PARSE_ERROR');
};

// `referenceFiles`: images the person uploaded, each with a role (params.referenceRoles; none = product photo). The first product photo is the photo that runs through the slides, in place of a product's
// photo; the AI designs the frames around it. Optional - without it the chosen product's photo is used, as before.
// What placement and the image prompt are told about the campaign. All from records already loaded: no extra AI call.
const campaignContext = ({ topic, pillarName, product, pack, opportunity }) => {
  const persona = pack?.facts?.persona || pack?.facts?.personas?.[0];
  return {
    category: cleanLine([product?.category, product?.name].filter(Boolean).join(' '), 120),
    objective: cleanLine([opportunity?.businessObjective, pillarName, topic].filter(Boolean).join('. '), 300),
    audience: cleanLine([opportunity?.audience, persona?.name, persona?.goals && JSON.stringify(persona.goals).replace(/[[\]{}"]/g, ' ')].filter(Boolean).join(', '), 200),
  };
};

const preparePlan = async (organizationId, userId, params, referenceFiles = [], approved = null) => {
  const { topic, pillarName, productName, useProductPhoto, useProductPhotoForCover, opportunityId, archetype: requestedArchetype, useGeneratedBackdrop, memoryText: givenMemory, memory: givenMemoryObject, dna: givenDna } = params;
  await assertMembership(organizationId, userId, EDITOR_ROLES);

  let opportunity = null;
  if (opportunityId) {
    opportunity = await ContentOpportunity.findOne({ where: { id: Number(opportunityId), organizationId } });
    if (!opportunity) throw new AppError('Content opportunity not found.', 404, 'NOT_FOUND');
  }

  // `useProductPhotoForCover` is the old name for the same switch (the photo now runs through the whole carousel, not just the cover)
  const wantPhoto = (useProductPhoto !== undefined ? useProductPhoto : useProductPhotoForCover !== undefined ? useProductPhotoForCover : true) !== false;
  // the context the writer sees is the pack for this carousel: the chosen (or topic-named) product and audience, not the whole catalogue
  const pack = await buildPack({ organizationId, task: 'carousel', request: { ...params, topic, pillarName, productName } });
  const contextText = pack.text;
  const brandProfile = pack.facts.brandProfile;
  // the product whose photo runs through the slides: the selected one (by id, else by name) when it has photos
  let product = null;
  const packedProduct = pack.facts.product;
  if (wantPhoto && packedProduct) product = packedProduct.images?.length ? packedProduct : null;
  else if (productName && wantPhoto) {
    product = await Product.findOne({ where: { organizationId, name: productName } });
    if (product && !product.images?.length) product = null;
  }

  // who decides the archetype: the person, else the Content Opportunity Engine, else the planner picks for itself
  // what this brand's own posts showed works comes last: it is only a default, and never overrides a choice that was made
  const dna = givenDna === undefined ? await contentDnaGuidance.forOrg(organizationId) : givenDna;
  const archetype = normalizeArchetype(requestedArchetype) || normalizeArchetype(opportunity && opportunity.archetype) || contentDnaGuidance.archetypeFrom(dna);
  // a caller that built the memory (a batch) passes both the text and the data; otherwise it is loaded here
  const loaded = givenMemory === undefined ? await forOrg(organizationId) : null;
  const memoryText = loaded ? loaded.text : givenMemory || '';
  const memory = loaded ? loaded.memory : givenMemoryObject || null;
  const roles = typeof params.referenceRoles === 'string' ? params.referenceRoles.split(',').map((r) => r.trim()) : params.referenceRoles || [];
  const uploads = (referenceFiles || []).map((f, i) => ({ file: f, role: roles[i] || 'product_identity' }))
    .filter((u) => u.file && u.file.buffer && String(u.file.mimetype || '').startsWith('image/'));
  const uploadedPhoto = uploads.find((u) => u.role === 'product_identity')?.file || null;
  const extras = uploads.filter((u) => u.file !== uploadedPhoto);
  const guiding = extras.filter((u) => u.role !== 'product_identity');
  if (extras.length && !uploadedPhoto && !product) {
    throw new AppError('Add a product photo or select a product: model, style, scene and layout pictures cannot define the product.', 400, 'VALIDATION_ERROR');
  }
  const planArgs = { topic, memoryText: [memoryText, dna && dna.text].filter(Boolean).join('\n\n'), contextText, opportunity, photoAvailable: !!product || !!uploadedPhoto, brandColors: brandProfile?.brandColors, archetype };
  if (approved) return { plan: approved, opportunity, pack, brandProfile, product, uploadedPhoto, extras, uploads, contentJudged: { sheet: null, history: [] } };
  let plan = await planStory(planArgs);

  // GENERATE -> QUALITY JUDGE -> pass? final : improve (the planner gets the editor's notes) -> plan again. The best plan seen is kept.
  let contentJudged = { sheet: null, history: [] };
  if (env.quality.enabled) {
    const recent = env.quality.antiGeneric ? await loadRecent(organizationId) : null;
    const subjectOf = (p) => ({ kind: 'carousel', topic, concept: p.concept, hook: p.slides[0].headline, cta: p.slides[p.slides.length - 1].headline, slides: p.slides });
    contentJudged = await runQualityLoop({
      draft: plan,
      maxRounds: env.quality.maxImproveRounds,
      judge: (p) => judgeContent({ ai: aiService, subject: subjectOf(p), facts: contextText, brandVoice: pack.brandVoice, recent, memory }),
      improve: (p, sheet) => planStory({ ...planArgs, archetype: p.archetype || archetype, feedback: improvementNotes(sheet) }),
    });
    plan = contentJudged.draft;
    if (contentJudged.sheet) {
      plan.quality = { content: qualityStore.summary(contentJudged.sheet, contentJudged.history) };
      if (contentJudged.sheet.generic && contentJudged.sheet.generic.generic) plan.warnings.push(`Quality judge: ${contentJudged.sheet.generic.message} Review the wording before posting.`);
      if (!contentJudged.sheet.passed) plan.warnings.push(`Quality judge: the copy scored ${contentJudged.sheet.overall}/10 (${contentJudged.sheet.verdict}) after ${contentJudged.history.length - 1} improvement round(s). Review it before posting.`);
    }
  }

  const mode = slideImages.chooseMode(plan, { requested: params.slideImagery || (guiding.length ? 'per_slide' : 'auto'), // these references only guide generated pictures
    photoAvailable: !!product || !!uploadedPhoto, enabled: env.carousel.slideImages });
  if (mode === 'per_slide') {
    let photo = uploadedPhoto?.buffer || null;
    if (!photo && product?.images?.[0]) photo = await fetchAsBuffer(product.images[0]).then((f) => f.buffer).catch(() => null);
    const cutout = env.carousel.composite && photo ? await composite.getCutout(photo) : null;
    plan = slideImages.applyStoryboard(plan, { roles: extras.map((u) => u.role), cutout: !!cutout, context: campaignContext({ topic, pillarName, product, pack, opportunity }) });
    if (env.carousel.composite && !cutout) plan.warnings = [...(plan.warnings || []), 'Product artwork will be redrawn by the image model. A product photo with a transparent background (PNG) keeps your exact artwork on stand-alone slides.'];
  }
  else if (extras.length) plan.warnings = [...(plan.warnings || []), `${extras.length} reference picture(s) not used: this carousel shares one background and makes no picture per slide.`];
  return { plan, opportunity, pack, brandProfile, product, uploadedPhoto, extras, uploads, contentJudged };
};

// What the storyboard token binds, taken from what was actually submitted (see carousel/storyboardSignature.js).
const signedInputs = async (organizationId, params, plan, { product, brandProfile, uploads }) => ({
  organizationId, params, plan, product, brandProfile, uploads,
  productPhoto: product?.images?.[0] && !uploads.some((u) => u.role === 'product_identity') ? await fetchAsBuffer(product.images[0]).then((f) => f.buffer).catch(() => null) : null,
});
const parsePlan = (approvedPlan) => {
  if (!approvedPlan) return null;
  try { return JSON.parse(approvedPlan); } catch (err) { throw new AppError('That storyboard no longer matches this request. Preview it again.', 400, 'STORYBOARD_MISMATCH'); }
};
const verifyApproved = async (organizationId, params, plan, prepared, signature) => {
  const problem = storyboardSignature.check(signature, await signedInputs(organizationId, params, plan, prepared));
  if (problem === 'expired') throw new AppError('That storyboard has expired. Preview it again.', 400, 'STORYBOARD_EXPIRED');
  if (problem) throw new AppError('That storyboard no longer matches this request (product, pictures, settings or plan changed). Preview it again.', 400, 'STORYBOARD_MISMATCH');
};

// Run BEFORE credits are reserved (see the route): reads the database and storage only, never an AI provider. generateCarousel checks again.
const verifyStoryboardRequest = async (organizationId, userId, params, referenceFiles = []) => {
  if (!params.approvedPlan) return;
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const prepared = await preparePlan(organizationId, userId, params, referenceFiles, parsePlan(params.approvedPlan));
  await verifyApproved(organizationId, params, parsePlan(params.approvedPlan), prepared, params.storyboardSignature);
};

const previewStoryboard = async (organizationId, userId, params, referenceFiles = []) => {
  const prepared = await preparePlan(organizationId, userId, params, referenceFiles);
  const copy = JSON.parse(JSON.stringify(prepared.plan));
  return { plan: copy, signature: storyboardSignature.sign(await signedInputs(organizationId, params, copy, prepared)) };
};

// A carousel deleted while it was being made: the photos saved for it after that go as well.
const forgetPhotosIfDeleted = async (carousel, plan) => {
  if (!(await Carousel.count({ where: { id: carousel.id } }))) await referencePhotos.removeUnused(carousel.organizationId, { plan });
};

const generateCarousel = async (organizationId, userId, params, referenceFiles = []) => {
  const { topic, pillarName, approvedPlan } = params;
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const approved = parsePlan(approvedPlan);
  const prepared = await preparePlan(organizationId, userId, params, referenceFiles, approved);
  const { opportunity, pack, brandProfile, product, uploadedPhoto, extras, contentJudged } = prepared;
  // verified before any row is written or picture requested; a copy, because generation fills the plan in
  if (approved) await verifyApproved(organizationId, params, JSON.parse(approvedPlan), prepared, params.storyboardSignature);
  const { useGeneratedBackdrop } = params;
  const plan = prepared.plan;
  const perSlide = plan.slideImagery === 'per_slide';

  const hook = plan.slides[0];
  const cta = plan.slides[plan.slides.length - 1];
  const carousel = await Carousel.create({
    organizationId,
    topic,
    pillarName: pillarName || null,
    coverHeadline: hook.headline,
    coverSubtext: hook.body || null,
    cta: cta.headline,
    archetype: plan.archetype,
    sourceProductId: product && !uploadedPhoto ? product.id : null,
    opportunityId: opportunity ? opportunity.id : null,
    plan,
    engineVersion: 2,
    status: 'pending',
  });

  try {
    // the photo is fetched once; if it cannot be reached the carousel is still made, without photo layouts, and the plan says so
    let photoBuffer = null;
    let photoMime = 'image/png';
    if (uploadedPhoto) {
      photoMime = uploadedPhoto.mimetype;
      photoBuffer = uploadedPhoto.buffer; // the person's own reference image wins over the catalogue photo
    } else if (product) {
      try {
        ({ buffer: photoBuffer, mimeType: photoMime } = await fetchAsBuffer(product.images[0]));
      } catch (err) {
        plan.warnings.push('The product photo could not be reached, so photo layouts were replaced with text layouts.');
      }
    }

    const brandLook = { colors: brandProfile?.brandColors || [], visualStyle: brandProfile?.visualStyle || '' };
    let pictures = [];
    let overlays = [];
    if (perSlide) {
      if (!photoBuffer) throw new AppError('The product photo could not be read, so no slides were generated.', 502, 'IMAGE_FETCH_ERROR');
      // kept for regenerating one slide later
      const reference = uploadedPhoto
        ? await referencePhotos.save(organizationId, photoBuffer, photoMime, 'c')
        : product.images[0];
      plan.productPhotoUrl = reference;
      const references = extras.map((u) => ({ role: u.role, buffer: u.file.buffer, mimeType: u.file.mimetype }));
      plan.references = [];
      for (const [i, r] of references.entries()) { // kept so one slide can be regenerated with the same person and style
        const url = await referencePhotos.save(organizationId, r.buffer, r.mimeType, `c${i}`);
        plan.references.push({ role: r.role, url, mimeType: r.mimeType });
      }
      const made = await makeSlideImages(carousel, plan, { buffer: photoBuffer, mimeType: photoMime }, brandLook, references);
      pictures = made.buffers;
      overlays = made.overlays;
      const wanted = plan.storyboard.filter((s) => s.needsImage).length;
      if (wanted && !made.buffers.some(Boolean)) throw new AppError('No slide pictures could be generated. Please try again.', 502, 'AI_PROVIDER_ERROR');
      for (const i of made.failed) {
        // never fall back to cropping the product photo again: the slide is drawn without a picture and says so
        plan.slides[i] = { ...plan.slides[i], layout: 'statement' };
        delete plan.storyboard[i].composite;
        plan.warnings.push(`slide ${i + 1}: its picture could not be generated. Regenerate that slide.`);
      }
    }

    // draws every frame; with a backdrop (for archetypes that use one) the picture is generated once, sliced, and shared. Anything going wrong with the
    // backdrop costs the backdrop, never the carousel.
    const build = async () => {
      let masterSlices = null; let scrim;
      let continuity = { mode: 'graphics' };
      let backdropFailed = false;
      if (!perSlide && master.wantsBackdrop(plan.archetype, useGeneratedBackdrop)) {
        try {
          const made = await master.generateMaster({ plan, imageProvider, timeoutMs: env.image.masterTimeoutMs });
          ({ slices: masterSlices } = await master.sliceMaster(made.buffer, made.grid, plan.slides.length, { imageTreatment: plan.designSystem.imageTreatment, primary: plan.designSystem.primaryColor }));
          scrim = master.scrimAlpha(plan.designSystem.primaryColor);
          const map = master.continuityMap(made.grid, plan.slides.length);
          continuity = { mode: 'master', grid: { cols: made.grid.cols, rows: made.grid.rows }, requestedAspect: made.grid.requestedAspect, exactAspect: made.grid.exact, received: made.received, scrimAlpha: scrim, seams: map.seams, continuousSeams: map.continuous, totalSeams: map.total };
        } catch (err) {
          masterSlices = null;
          backdropFailed = true;
          continuity = { mode: 'graphics', reason: 'backdrop_unavailable' };
        }
      }
      plan.continuity = continuity;
      const frames = await renderCarousel({ plan: { ...plan, continuity }, photoBuffer, masterSlices, scrimAlpha: scrim, slideImages: pictures, overlays });
      return { frames, continuity, backdropFailed };
    };

    let built = await build();
    // QUALITY JUDGE on the finished frames (one contact sheet). If they fall short and a generated backdrop was used, the backdrop is generated once more and
    // the better of the two renders is kept: that is the one lever that changes how the pictures look without changing the story.
    const brand = { colors: brandProfile?.brandColors || [], visualStyle: brandProfile?.visualStyle || '' };
    let visual = null; let visualHistory = [];
    if (env.quality.enabled) {
      const judgeFrames = (b) => judgeCarouselVisual({ ai: aiService, frameBuffers: b.frames.map((f) => f.buffer), plan: { ...plan, continuity: b.continuity }, brand, productName: product ? product.name : null });
      const first = await judgeFrames(built);
      if (first.status === 'ok') {
        visual = first.sheet; visualHistory = [{ round: 0, overall: first.sheet.overall, verdict: first.sheet.verdict }];
        if (!visual.passed && built.continuity.mode === 'master' && env.quality.maxImproveRounds > 0) {
          const again = await build();
          const second = again.continuity.mode === 'master' ? await judgeFrames(again) : { status: 'skipped' };
          if (second.status === 'ok') {
            visualHistory.push({ round: 1, overall: second.sheet.overall, verdict: second.sheet.verdict });
            if (better(second.sheet, visual)) { visual = second.sheet; built = again; } else plan.continuity = built.continuity;
          } else plan.continuity = built.continuity;
        }
        plan.quality = { ...(plan.quality || {}), visual: qualityStore.summary(visual, visualHistory) };
        if (!visual.passed) plan.warnings.push(`Quality judge: the frames scored ${visual.overall}/10 (${visual.verdict}). Review the design before posting.`);
      }
    }
    plan.continuity = built.continuity;
    // the same claim guard as post copy: every price, offer, statistic or award on the slides must be in the business's own facts
    const claims = checkClaims(plan.slides.map((sl) => `${sl.headline || ''}. ${sl.body || ''}`).join('\n'), pack.facts);
    plan.claims = { blocked: claims.blocked.map((c) => ({ type: c.type, text: c.text })), warnings: claims.warnings.map((c) => ({ type: c.type, text: c.text })) };
    for (const c of claims.blocked.slice(0, 3)) plan.warnings.push(`Unverified claim: ${c.reason}`);
    if (built.backdropFailed) plan.warnings.push('The generated background picture was not available, so the carousel was drawn with shared graphics instead.');
    const { frames } = built;
    frames.forEach((f, i) => {
      if (f.layout !== f.requestedLayout) plan.warnings.push(`slide ${i + 1}: ${f.requestedLayout} needs a product photo; drew ${f.layout} instead`);
      if (f.truncated) plan.warnings.push(`slide ${i + 1}: the text was too long for the frame and was shortened`);
    });

    const logoUrl = brandProfile?.logoUrl ? buildDisplayUrl(organizationId, brandProfile.logoUrl) : null;
    const rendered = [];
    for (const [i, frame] of frames.entries()) {
      const isFirst = i === 0;
      const isLast = i === frames.length - 1;
      // the brand mark closes and opens the story
      const buffer = logoUrl && (isFirst || isLast) ? await compositeLogo(frame.buffer, logoUrl) : frame.buffer;
      const url = await saveFrame(carousel.id, i, frames.length, buffer);
      rendered.push({ url, layout: frame.layout, buffer });
    }

    const slides = plan.slides.slice(1).map((s, k) => ({
      id: `s${k + 1}`, heading: s.headline, body: s.body, role: s.role, layout: rendered[k + 1].layout, imageUrl: rendered[k + 1].url, ...(k === plan.slides.length - 2 ? { isCta: true } : {}),
    }));
    carousel.changed('plan', true); // the same object was filled in since the row was created, which would otherwise not be saved
    await carousel.update({ status: 'completed', coverImageUrl: rendered[0].url, slides, plan });
    await reviewSlides(organizationId, carousel, rendered, {
      photoBuffer, productName: product ? product.name : null, brand,
      // the carousel-wide judge sees one contact sheet, so a weak result cannot be pinned on a slide: none of them counts as passed on its own
      weakDesign: !!visual && !visual.passed,
      missing: (plan.storyboard || []).filter((s) => s.needsImage && plan.slides[s.index].layout !== s.layout).map((s) => s.index),
    });
    await qualityStore.record({ organizationId, subjectType: 'carousel', subjectId: carousel.id, kind: 'content', sheet: contentJudged.sheet, history: contentJudged.history });
    await qualityStore.record({ organizationId, subjectType: 'carousel', subjectId: carousel.id, kind: 'creative', sheet: visual, history: visualHistory });
    if (opportunity && ['suggested', 'approved'].includes(opportunity.status)) await opportunity.update({ status: 'used' });
    await forgetPhotosIfDeleted(carousel, plan);
    return shownWithLimit(carousel, organizationId);
  } catch (err) {
    console.error(JSON.stringify({ event: 'carousel_render_failed', errorType: err && err.name }));
    await carousel.update({ status: 'failed', errorMessage: cleanLine(err.message, 300) || 'Unknown error' });
    await forgetPhotosIfDeleted(carousel, plan);
    return shownWithLimit(carousel, organizationId);
  }
};

const saveFrame = async (carouselId, i, n, buffer) => (await storage.saveFile(buffer, {
  folder: 'carousels',
  filename: `carousel-${i === 0 ? 'cover' : i === n - 1 ? 'cta' : 'slide'}-${carouselId}-${i}-${randomFilenameToken()}.png`,
})).url;

// One attempt and one retry per picture. A failure costs that picture only.
const makeSlideImage = async (request) => {
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try { return await imageProvider.generateImage(request); } catch (err) { console.error(JSON.stringify({ event: 'carousel_slide_image_failed', attempt, errorType: err && err.name })); }
  }
  return null;
};
// A composited slide needs the cut-out; without one the picture is generated as usual and the slide is no longer marked composite.
const cutoutFor = async (plan, product) => {
  const cutout = plan.storyboard.some((s) => s.composite) ? await composite.getCutout(product.buffer) : null;
  if (!cutout) plan.storyboard.forEach((s) => { delete s.composite; });
  return cutout;
};
const slidePicture = async ({ plan, index, product, references, brand, instruction, cutout }) => {
  const shot = plan.storyboard[index];
  if (plan.slides[index].layout === 'before_after') {
    const before = await makeSlideImage(slideImages.buildBeforeRequest({ plan, index, references, brand, instruction }));
    const after = before && await makeSlideImage(slideImages.buildSlideRequest({ plan, index, product, references, brand, instruction }));
    return { image: after ? { before, after } : null };
  }
  if (!shot.composite) return { image: await makeSlideImage(slideImages.buildSlideRequest({ plan, index, product, references, brand, instruction })) };
  const image = await makeSlideImage(slideImages.buildSceneRequest({ plan, index, references, brand, instruction }));
  return image ? { image, overlay: await composite.productLayers(cutout, shot.placement, plan.slides[index].layout === 'photo_split' ? composite.SPLIT_BASE_Y : undefined) } : { image: null };
};
// What the model actually returned, recorded per slide so a wrong shape or a small picture can be seen.
const sizeOf = async (image) => sharp(image.after || image).metadata().then((m) => `${m.width}x${m.height}`).catch(() => null);
// The background as generated, before the product is placed: kept so a visual fault can be traced to its source. The original artwork is plan.productPhotoUrl.
const keepScene = async (carouselId, i, buffer) => (await storage.saveFile(buffer, { folder: 'carousel-scenes', filename: `scene-${carouselId}-${i}-${randomFilenameToken()}.png` })
  .catch(() => ({ url: null }))).url;
const makeSlideImages = async (carousel, plan, product, brand, references) => {
  const cutout = await cutoutFor(plan, product);
  const overlays = [];
  const buffers = [];
  const failed = [];
  const wanted = plan.storyboard.filter((s) => s.needsImage).map((s) => s.index);
  for (let at = 0; at < wanted.length; at += 2) { // two at a time
    await Promise.all(wanted.slice(at, at + 2).map(async (i) => {
      const made = await slidePicture({ plan, index: i, product, references, brand, cutout });
      buffers[i] = made.image;
      if (made.image) plan.storyboard[i].pictureSize = await sizeOf(made.image);
      overlays[i] = made.overlay;
      if (made.overlay) plan.storyboard[i].sceneUrl = await keepScene(carousel.id, i, made.image);
      if (!buffers[i]) failed.push(i);
    }));
    carousel.changed('status', true); // a heartbeat, so a long generation is not taken for a dead one
    await carousel.save();
  }
  return { buffers, overlays, failed: failed.sort() };
};

// Remaking a slide is free of credits, so capped: how many times is a published credit rule (and a paid term never has fewer than when it was bought).
const remakeLimit = async (organizationId) => (await require('./pricing/resolver').rulesFor(Number(organizationId))).slideRegenerations;
const withLimit = (carousel, limit) => { carousel.setDataValue('slideRegenerationLimit', limit); return carousel; };
// what the screen is told; a problem reading it must never turn a finished carousel into a failed request
const shownWithLimit = async (carousel, organizationId) => withLimit(carousel, await remakeLimit(organizationId).catch(() => carousel.slideRegenerationLimit));

// Remakes one slide's picture. Every other slide's file is left exactly as it was; the new one starts unapproved.
const regenerateSlide = async (organizationId, userId, carouselId, slideKey, instruction = '') => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const find = (options) => Carousel.findOne({ where: { id: carouselId, organizationId }, ...options });
  const first = await find();
  if (!first) throw new AppError('Carousel not found.', 404, 'NOT_FOUND');
  const plan = first.plan;
  if (plan?.slideImagery !== 'per_slide') throw new AppError('Only carousels with their own picture per slide can regenerate one slide.', 400, 'VALIDATION_ERROR');
  const index = slideKey === 'cover' ? 0 : first.slides.findIndex((s) => s.id === slideKey) + 1;
  if (index < 0 || (slideKey !== 'cover' && index === 0) || !plan.storyboard[index]?.needsImage) throw new AppError('That slide has no picture to regenerate.', 404, 'NOT_FOUND');

  const limit = await remakeLimit(organizationId);
  // reserve the attempt under a row lock, so parallel clicks cannot go past the cap
  const bump = (by) => Carousel.sequelize.transaction(async (t) => {
    const row = await find({ transaction: t, lock: t.LOCK.UPDATE });
    const counts = { ...(row.plan.regenerations || {}) };
    if (by > 0 && (counts[slideKey] || 0) >= limit) throw new AppError(limit ? `This slide has already been regenerated ${limit} time${limit === 1 ? '' : 's'}.` : 'Regenerating a single slide is not available.', 429, 'REGENERATION_LIMIT');
    counts[slideKey] = (counts[slideKey] || 0) + by;
    await row.update({ plan: { ...row.plan, regenerations: counts } }, { transaction: t });
  });
  await bump(1);

  try {
    let product;
    try { product = await readReference(organizationId, plan.productPhotoUrl); } catch (err) { throw new AppError('The original product photo could not be read, so the slide was not changed.', 502, 'IMAGE_FETCH_ERROR'); }
    let references;
    try {
      references = await Promise.all((plan.references || []).map(async (r) => ({ role: r.role, ...(await readReference(organizationId, r.url)) })));
    } catch (err) {
      // never quietly swap the person or the style
      throw new AppError('A reference picture of this carousel could not be read, so the slide was not changed.', 502, 'IMAGE_FETCH_ERROR');
    }
    const brandProfile = await BrandProfile.findOne({ where: { organizationId } });
    const brand = { colors: brandProfile?.brandColors || [], visualStyle: brandProfile?.visualStyle || '' };
    const cutout = await cutoutFor(plan, product);
    // the picture is requested for the planned layout, even if a failed first attempt left a drawn stand-in
    const { image: picture, overlay } = await slidePicture({ plan: { ...plan, slides: plan.slides.map((x, n) => (n === index ? { ...x, layout: plan.storyboard[index].layout || 'photo_full' } : x)) }, index, product, references, brand, instruction: cleanLine(instruction, 300), cutout });
    if (!picture) throw new AppError('The new picture could not be generated. The slide was not changed.', 502, 'AI_PROVIDER_ERROR');
    const planned = plan.storyboard[index].layout || 'photo_full';
    const planNow = { ...plan, slides: plan.slides.map((s, i) => (i === index ? { ...s, layout: planned } : s)) };
    const pictures = [];
    pictures[index] = picture;
    const overlays = [];
    overlays[index] = overlay;
    const frames = await renderCarousel({ plan: planNow, photoBuffer: product.buffer, slideImages: pictures, overlays });
    let { buffer } = frames[index];
    if (brandProfile?.logoUrl && (index === 0 || index === frames.length - 1)) buffer = await compositeLogo(buffer, buildDisplayUrl(organizationId, brandProfile.logoUrl));
    const url = await saveFrame(carouselId, index, frames.length, buffer);
    const sceneUrl = overlay ? await keepScene(carouselId, index, picture) : null;
    const pictureSize = await sizeOf(picture);

    await Carousel.sequelize.transaction(async (t) => {
      const row = await find({ transaction: t, lock: t.LOCK.UPDATE });
      const values = index === 0
        ? { coverImageUrl: url }
        : { slides: row.slides.map((s, i) => (i === index - 1 ? { ...s, imageUrl: url, layout: frames[index].layout } : s)) };
      const current = {
        ...row.plan,
        slides: row.plan.slides.map((s, i) => (i === index ? planNow.slides[i] : s)),
        storyboard: row.plan.storyboard.map((s, i) => (i === index ? { ...s, composite: !!overlay, sceneUrl, pictureSize } : s)),
      };
      await row.update({ ...values, plan: current }, { transaction: t });
    });
    const carousel = await find();
    await reviewSlides(organizationId, carousel, [{ url, layout: frames[index].layout, buffer }], { photoBuffer: product.buffer, productName: null, brand });
    return shownWithLimit(carousel, organizationId);
  } catch (err) {
    await bump(-1);
    throw err;
  }
};

// Every finished frame (cover and slides) gets its own review and quality state. A frame that cannot be reviewed stays 'unjudged'; nothing here fails the carousel.
const reviewSlides = async (organizationId, carousel, rendered, { photoBuffer, productName, brand, weakDesign = false, missing = [] }) => {
  const items = assetGate.carouselItems(carousel);
  for (const [i, frame] of rendered.entries()) {
    const productExpected = !!photoBuffer && ['photo_full', 'photo_split', 'closeup', 'before_after'].includes(frame.layout);
    const review = env.socialPost.visionReview
      ? await reviewPicture({
        ai: aiProvider, picture: frame.buffer, reference: productExpected ? { buffer: photoBuffer } : null,
        spec: { designed: true, productName: productExpected ? productName || 'the product in the reference photo' : null, brand },
      })
      : { status: 'disabled' };
    const item = items.find((x) => x.imageUrl === frame.url);
    const doubts = [...(weakDesign ? ['carousel_design_weak'] : []), ...(missing.includes(i) ? ['picture_missing'] : [])];
    const quality = doubts.length ? { review, passed: false, issues: doubts } : { review };
    if (item) await assetGate.record(organizationId, { ...item, quality, productExpected, hasReference: productExpected }, frame.buffer);
  }
};

const listCarousels = async (organizationId, userId) => {
  await assertMembership(organizationId, userId);
  const limit = await remakeLimit(organizationId);
  return (await Carousel.findAll({ where: { organizationId }, order: [['createdAt', 'DESC']] })).map((c) => withLimit(c, limit));
};

const deleteCarousel = async (organizationId, userId, carouselId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const carousel = await Carousel.findOne({ where: { id: carouselId, organizationId } });
  if (!carousel) throw new AppError('Carousel not found.', 404, 'NOT_FOUND');
  await carousel.destroy();
  await referencePhotos.removeUnused(organizationId, carousel);
};

module.exports = { generateCarousel, previewStoryboard, verifyStoryboardRequest, regenerateSlide, listCarousels, deleteCarousel, ARCHETYPES };
