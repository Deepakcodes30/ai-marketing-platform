const sharp = require('sharp');
const axios = require('axios');
const { Creative, BrandProfile, Product } = require('../models');
const { assertMembership } = require('./organizationAccess.service');
const { buildContext } = require('./businessBrain.service');
const imageProvider = require('./image');
const storage = require('./storage');
const AppError = require('../errors/AppError');
const { CREATIVE_TYPE_ASPECT_DEFAULTS } = require('../validators/creative.validator');

const EDITOR_ROLES = ['owner', 'admin', 'editor'];
const MAX_REFERENCE_IMAGES = 3;

const buildImagePrompt = async (organizationId, { creativeType, prompt, productName }) => {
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

  const typeGuidance = {
    image: 'A clean, professional standalone image.',
    product_creative: 'A polished product-focused creative suitable for e-commerce or a product page.',
    social_post: 'An eye-catching social media feed post.',
    carousel: 'A cover slide suitable for the first image of a social media carousel.',
    ad_creative: 'A high-converting paid social advertisement creative.',
    thumbnail: 'A bold, high-contrast video thumbnail designed to stand out in a feed.',
    banner: 'A wide web banner suitable for a website header or promotional placement.',
  };
  parts.push(typeGuidance[creativeType]);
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

// Resolves the actual reference images for this generation, from whichever
// source was given. This is the core fix for the original design flaw:
// without a real photo of the real product, generation is refused outright
// rather than falling back to a blind, brand-mismatched hallucination.
const resolveReferenceImages = async (organizationId, { productName, uploadedFiles }) => {
  if (uploadedFiles?.length) {
    return {
      images: uploadedFiles.slice(0, MAX_REFERENCE_IMAGES).map((f) => ({ buffer: f.buffer, mimeType: f.mimetype })),
      sourceProductId: null,
      sourceUrls: null, // populated after upload to storage, in generateCreative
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
    const images = await Promise.all(
      urls.map(async (url) => {
        const response = await axios.get(url, { responseType: 'arraybuffer', timeout: 10000 });
        return { buffer: Buffer.from(response.data), mimeType: mimeFromUrl(url) };
      })
    );
    return { images, sourceProductId: product.id, sourceUrls: urls, uploadedBuffers: null };
  }

  throw new AppError(
    'At least one reference image is required — select a product with photos, or upload one directly.',
    400,
    'VALIDATION_ERROR'
  );
};

const generateCreative = async (organizationId, userId, data, uploadedFiles) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);

  const { creativeType, prompt, productName, pillarName, includeLogo } = data;
  const aspectRatio = data.aspectRatio || CREATIVE_TYPE_ASPECT_DEFAULTS[creativeType];

  // Resolve references BEFORE creating any record - a request with no real
  // product photo available shouldn't even show up as a "failed" attempt,
  // since it never reached the point of asking the AI for anything.
  const { images: referenceImages, sourceProductId, sourceUrls, uploadedBuffers } = await resolveReferenceImages(
    organizationId,
    { productName, uploadedFiles }
  );

  let referenceImageUrls = sourceUrls;
  if (uploadedBuffers) {
    // Persist ad-hoc uploads too, for the same auditability reason product
    // images already have permanent URLs - so it's always inspectable
    // afterward what actually informed a given creative.
    referenceImageUrls = await Promise.all(
      uploadedBuffers.map(async (f, i) => {
        const filename = `reference-${organizationId}-${Date.now()}-${i}.${f.mimetype.split('/')[1] || 'jpg'}`;
        const { url } = await storage.saveFile(f.buffer, { folder: 'creative-references', filename });
        return url;
      })
    );
  }

  const creative = await Creative.create({
    organizationId,
    creativeType,
    prompt,
    aspectRatio,
    productName: productName || null,
    pillarName: pillarName || null,
    includeLogo: includeLogo !== false,
    referenceImageUrls,
    sourceProductId,
    status: 'pending',
  });

  try {
    const fullPrompt = await buildImagePrompt(organizationId, { creativeType, prompt, productName });

    let imageBuffer = await imageProvider.generateImage({ prompt: fullPrompt, aspectRatio, referenceImages });

    if (creative.includeLogo) {
      const brandProfile = await BrandProfile.findOne({ where: { organizationId } });
      if (brandProfile?.logoUrl) {
        imageBuffer = await compositeLogo(imageBuffer, brandProfile.logoUrl);
      }
    }

    const filename = `creative-${creative.id}-${Date.now()}.png`;
    const { url } = await storage.saveFile(imageBuffer, { folder: 'creatives', filename });

    await creative.update({ status: 'completed', imageUrl: url });
    return creative;
  } catch (err) {
    console.error('[creativeGeneration] generation failed:', err);
    await creative.update({ status: 'failed', errorMessage: err.message || 'Unknown error' });
    return creative;
  }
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

module.exports = { generateCreative, listCreatives, deleteCreative };
