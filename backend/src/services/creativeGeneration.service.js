const sharp = require('sharp');
const axios = require('axios');
const { randomFilenameToken } = require('../utils/randomFilename.util');
const { buildDisplayUrl } = require('./privateAsset.service');
const { Creative, BrandProfile, Product, CreativeBrief } = require('../models');
const { loadBriefPrompt } = require('./creativeBrief.service');
const { assertMembership } = require('./organizationAccess.service');
const { buildContext } = require('./businessBrain.service');
const imageProvider = require('./image');
const storage = require('./storage');
const AppError = require('../errors/AppError');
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

const buildImagePrompt = async (organizationId, { creativeType, prompt, productName, creativeBriefId }) => {
  // A creative made from a structured brief gets the brief (which already carries brand colours, style and tone), not the plain prompt assembly below.
  if (creativeBriefId) {
    const fromBrief = await loadBriefPrompt(organizationId, creativeBriefId, { creativeType, productName, extraDirection: prompt });
    if (fromBrief) return fromBrief;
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

  parts.push(CREATIVE_TYPE_GUIDANCE[creativeType]);
  parts.push(
    'The reference image(s) provided show the actual real product - keep the product itself accurate and recognizable, only changing the scene, background, lighting, and composition around it. Do not include any text, logos, or watermarks in the image itself - those are added separately.'
  );

  return parts.join(' ');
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

// Resolves the actual reference images for a NEW generation, from whichever
// source was given. This is the core fix for the original design flaw:
// without a real photo of the real product, generation is refused outright
// rather than falling back to a blind, brand-mismatched hallucination.
const resolveReferenceImages = async (organizationId, { productName, uploadedFiles }) => {
  if (uploadedFiles?.length) {
    return {
      images: uploadedFiles.slice(0, MAX_REFERENCE_IMAGES).map((f) => ({ buffer: f.buffer, mimeType: f.mimetype })),
      sourceProductId: null,
      uploadedBuffers: uploadedFiles.slice(0, MAX_REFERENCE_IMAGES),
    };
  }

  if (productName) {
    const product = await Product.findOne({ where: { organizationId, name: productName } });
    if (!product) throw new AppError('Selected product not found.', 404, 'NOT_FOUND');
    if (!product.images?.length) {
      throw new AppError(
        `"${product.name}" has no photos yet. Add product photos first, or upload a reference image directly for this generation.`,
        400,
        'VALIDATION_ERROR'
      );
    }

    const urls = product.images.slice(0, MAX_REFERENCE_IMAGES);
    const images = await Promise.all(urls.map(fetchAsBuffer));
    return { images, sourceProductId: product.id, sourceUrls: urls, uploadedBuffers: null };
  }

  throw new AppError(
    'At least one reference image is required — select a product with photos, or upload one directly.',
    400,
    'VALIDATION_ERROR'
  );
};

// One real attempt: calls the image provider, composites the logo (if
// requested) onto a copy, and persists both the pre-logo base image and the
// final image. Storing both matters for revise() below - editing a
// logo'd image as the reference would bake a stale logo into the next
// AI edit, then get a second logo composited on top of that.
const runOneGeneration = async (organizationId, { fullPrompt, aspectRatio, referenceImages, includeLogo, idHint }) => {
  const baseBuffer = await imageProvider.generateImage({ prompt: fullPrompt, aspectRatio, referenceImages });

  const baseFilename = `creative-base-${idHint}-${randomFilenameToken()}.png`;
  const { url: baseImageUrl } = await storage.saveFile(baseBuffer, { folder: 'creatives', filename: baseFilename });

  let finalBuffer = baseBuffer;
  if (includeLogo) {
    const brandProfile = await BrandProfile.findOne({ where: { organizationId } });
    if (brandProfile?.logoUrl) {
      finalBuffer = await compositeLogo(baseBuffer, buildDisplayUrl(organizationId, brandProfile.logoUrl));
    }
  }

  const finalFilename = `creative-${idHint}-${randomFilenameToken()}.png`;
  const { url: imageUrl } = await storage.saveFile(finalBuffer, { folder: 'creatives', filename: finalFilename });

  return { baseImageUrl, imageUrl };
};

// Generates CANDIDATE_COUNT independent attempts from the same brief, for
// the user to pick between - run sequentially (not Promise.all) to avoid
// tripping a per-minute rate limit with near-simultaneous calls.
const generateCreative = async (organizationId, userId, data, uploadedFiles) => {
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

  // Resolve references BEFORE creating any record - a request with no real
  // product photo available shouldn't even show up as a "failed" attempt,
  // since it never reached the point of asking the AI for anything.
  const { images: referenceImages, sourceProductId, sourceUrls, uploadedBuffers } = await resolveReferenceImages(
    organizationId,
    { productName, uploadedFiles }
  );

  let referenceImageUrls = sourceUrls;
  if (uploadedBuffers) {
    referenceImageUrls = await Promise.all(
      uploadedBuffers.map(async (f, i) => {
        const filename = `reference-${organizationId}-${randomFilenameToken()}-${i}.${f.mimetype.split('/')[1] || 'jpg'}`;
        const { url } = await storage.saveFile(f.buffer, { folder: 'creative-references', filename });
        return url;
      })
    );
  }

  const fullPrompt = await buildImagePrompt(organizationId, { creativeType, prompt, productName, creativeBriefId });

  const candidates = [];
  for (let i = 0; i < CANDIDATE_COUNT; i++) {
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
      creativeBriefId,
      status: 'pending',
    });

    try {
      const { baseImageUrl, imageUrl } = await runOneGeneration(organizationId, {
        fullPrompt,
        aspectRatio,
        referenceImages,
        includeLogo: includeLogoBool,
        idHint: creative.id,
      });
      await creative.update({ status: 'completed', baseImageUrl, imageUrl });
    } catch (err) {
      console.error(`[creativeGeneration] candidate ${i + 1}/${CANDIDATE_COUNT} failed:`, err);
      await creative.update({ status: 'failed', errorMessage: err.message || 'Unknown error' });
    }

    candidates.push(creative);
  }

  return candidates;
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
    const referenceImages = await Promise.all(creative.referenceImageUrls.map(fetchAsBuffer));
    const fullPrompt = await buildImagePrompt(organizationId, {
      creativeType: creative.creativeType,
      prompt: creative.prompt,
      productName: creative.productName,
      creativeBriefId: creative.creativeBriefId,
    });

    const { baseImageUrl, imageUrl } = await runOneGeneration(organizationId, {
      fullPrompt,
      aspectRatio: creative.aspectRatio,
      referenceImages,
      includeLogo: creative.includeLogo,
      idHint: creative.id,
    });

    await creative.update({ status: 'completed', baseImageUrl, imageUrl, reviewed: false });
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

    const { baseImageUrl, imageUrl } = await runOneGeneration(organizationId, {
      fullPrompt: instruction,
      aspectRatio: creative.aspectRatio,
      referenceImages: [referenceImage],
      includeLogo: creative.includeLogo,
      idHint: creative.id,
    });

    await creative.update({
      status: 'completed',
      baseImageUrl,
      imageUrl,
      revisionInstruction: instruction,
      reviewed: false,
    });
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
  regenerateCreative,
  reviseCreative,
  markReviewed,
  listCreatives,
  deleteCreative,
  downloadCreative,
  compositeLogo,
  fetchAsBuffer,
};
