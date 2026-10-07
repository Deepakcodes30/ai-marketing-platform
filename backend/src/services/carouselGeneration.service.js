const aiLog = require('../utils/aiLog.util');
const sharp = require('sharp');
const { randomFilenameToken } = require('../utils/randomFilename.util');
const { buildDisplayUrl } = require('./privateAsset.service');
const { Carousel, Product } = require('../models');
const { assertMembership } = require('./organizationAccess.service');
const { buildContext, formatContextAsText } = require('./businessBrain.service');
const { compositeLogo, fetchAsBuffer } = require('./creativeGeneration.service');
const { parseAiJson } = require('../utils/parseAiJson.util');
const aiProvider = require('./ai');
const storage = require('./storage');
const AppError = require('../errors/AppError');

const EDITOR_ROLES = ['owner', 'admin', 'editor'];
const SLIDE_SIZE = 1080; // square, matching Instagram carousel convention

const CAROUSEL_SYSTEM_PROMPT = `You are a social media carousel content strategist. Given a topic, create a complete Instagram carousel structure grounded in the business context below (including brand voice, where defined). This is a text/argument-style carousel (like a magazine spread), not a product photoshoot - focus on clear, punchy, scannable copy, since each slide is read in under 2 seconds.

Respond with ONLY a JSON object, no other text, no markdown fences, matching exactly this shape:
{
  "coverHeadline": "string (short, bold, hooks attention - under 8 words)",
  "coverSubtext": "string (optional one-line supporting text, can be an empty string)",
  "slides": [
    {"heading": "string (under 6 words)", "body": "string (under 20 words)"}
  ],
  "cta": "string (short call to action for the final slide, under 8 words)"
}
Generate 5 to 7 content slides.`;

const escapeXml = (str = '') =>
  str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');

const wrapText = (text, maxCharsPerLine) => {
  const words = (text || '').split(' ').filter(Boolean);
  const lines = [];
  let current = '';
  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    if (test.length > maxCharsPerLine && current) {
      lines.push(current);
      current = word;
    } else {
      current = test;
    }
  }
  if (current) lines.push(current);
  return lines;
};

// Picks readable text color against a given background hex, so the design
// works regardless of how light or dark the brand's chosen color is.
const pickTextColor = (hexColor) => {
  const hex = (hexColor || '#5B4FE5').replace('#', '');
  const r = parseInt(hex.substring(0, 2), 16) || 0;
  const g = parseInt(hex.substring(2, 4), 16) || 0;
  const b = parseInt(hex.substring(4, 6), 16) || 0;
  const brightness = (r * 299 + g * 587 + b * 114) / 1000;
  return brightness > 150 ? '#111111' : '#FFFFFF';
};

const buildSlideSvg = ({ width, height, heading, body, textColor, isPhotoBackground }) => {
  const headingFontSize = Math.round(width * 0.075);
  const bodyFontSize = Math.round(width * 0.04);
  const lineHeight = 1.25;

  const headingLines = wrapText(heading, 18);
  const bodyLines = wrapText(body, 34);

  const headingTspans = headingLines
    .map((line, i) => `<tspan x="50%" dy="${i === 0 ? 0 : headingFontSize * lineHeight}">${escapeXml(line)}</tspan>`)
    .join('');
  const bodyTspans = bodyLines
    .map((line, i) => `<tspan x="50%" dy="${i === 0 ? 0 : bodyFontSize * lineHeight}">${escapeXml(line)}</tspan>`)
    .join('');

  const headingY = height * 0.4;
  const bodyY = headingY + headingLines.length * headingFontSize * lineHeight + bodyFontSize * 1.4;

  // Photo backgrounds get a dark gradient overlay in the text area so
  // white text stays readable regardless of what's underneath.
  const overlay = isPhotoBackground
    ? `<rect x="0" y="${height * 0.28}" width="100%" height="${height * 0.72}" fill="black" fill-opacity="0.5"/>`
    : '';

  return `<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">
    ${overlay}
    <text x="50%" y="${headingY}" font-family="Arial, Helvetica, sans-serif" font-size="${headingFontSize}" font-weight="bold" fill="${textColor}" text-anchor="middle">${headingTspans}</text>
    ${body ? `<text x="50%" y="${bodyY}" font-family="Arial, Helvetica, sans-serif" font-size="${bodyFontSize}" fill="${textColor}" text-anchor="middle">${bodyTspans}</text>` : ''}
  </svg>`;
};

// Renders one slide: a background (brand-colored, or a real product photo
// cropped to fit) with the heading/body composited on top as real
// typography - no AI image generation involved, so this works regardless
// of the image-generation provider's availability.
const renderSlide = async ({ heading, body, backgroundColor, productImageUrl, textColor }) => {
  let base;
  if (productImageUrl) {
    const { buffer } = await fetchAsBuffer(productImageUrl);
    base = await sharp(buffer).resize(SLIDE_SIZE, SLIDE_SIZE, { fit: 'cover' }).png().toBuffer();
  } else {
    base = await sharp({
      create: { width: SLIDE_SIZE, height: SLIDE_SIZE, channels: 3, background: backgroundColor },
    })
      .png()
      .toBuffer();
  }

  const svg = buildSlideSvg({
    width: SLIDE_SIZE,
    height: SLIDE_SIZE,
    heading,
    body,
    textColor: productImageUrl ? '#FFFFFF' : textColor,
    isPhotoBackground: !!productImageUrl,
  });

  return sharp(base).composite([{ input: Buffer.from(svg), top: 0, left: 0 }]).png().toBuffer();
};

const generateCarousel = async (organizationId, userId, { topic, pillarName, productName, useProductPhotoForCover }) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);

  const context = await buildContext(organizationId);
  const contextText = formatContextAsText(context);
  const brandProfile = context.brandProfile;
  const backgroundColor = brandProfile?.brandColors?.[0] || '#5B4FE5';
  const textColor = pickTextColor(backgroundColor);

  let raw;
  try {
    raw = await aiProvider.generateText({
      system: CAROUSEL_SYSTEM_PROMPT,
      prompt: `Topic: ${topic}\n\nBusiness context:\n${contextText}`,
      maxTokens: 3000,
    });
  } catch (err) {
    console.error('[carouselGeneration] AI text generation failed:', err);
    throw new AppError('Could not generate carousel content right now. Please try again.', 502, 'AI_PROVIDER_ERROR');
  }

  const parsed = parseAiJson(raw);
  if (!parsed?.slides?.length) {
    aiLog.failure({ operation: 'carouselGeneration', kind: 'parse_failure', raw });
    throw new AppError('Could not parse the generated carousel. Please try again.', 502, 'AI_PARSE_ERROR');
  }

  const carousel = await Carousel.create({
    organizationId,
    topic,
    pillarName: pillarName || null,
    coverHeadline: parsed.coverHeadline,
    coverSubtext: parsed.coverSubtext || null,
    cta: parsed.cta,
    status: 'pending',
  });

  try {
    let coverProductPhotoUrl = null;
    let sourceProductId = null;
    if (productName && useProductPhotoForCover) {
      const product = await Product.findOne({ where: { organizationId, name: productName } });
      if (product?.images?.length) {
        coverProductPhotoUrl = product.images[0];
        sourceProductId = product.id;
      }
    }
    if (sourceProductId) await carousel.update({ sourceProductId });

    const coverBuffer = await renderSlide({
      heading: parsed.coverHeadline,
      body: parsed.coverSubtext || '',
      backgroundColor,
      productImageUrl: coverProductPhotoUrl,
      textColor,
    });

    let finalCoverBuffer = coverBuffer;
    if (brandProfile?.logoUrl) {
      finalCoverBuffer = await compositeLogo(coverBuffer, buildDisplayUrl(organizationId, brandProfile.logoUrl));
    }
    const { url: coverImageUrl } = await storage.saveFile(finalCoverBuffer, {
      folder: 'carousels',
      filename: `carousel-cover-${carousel.id}-${randomFilenameToken()}.png`,
    });

    const renderedSlides = [];
    for (const [i, slide] of parsed.slides.entries()) {
      const buffer = await renderSlide({ heading: slide.heading, body: slide.body, backgroundColor, textColor });
      const { url } = await storage.saveFile(buffer, {
        folder: 'carousels',
        filename: `carousel-slide-${carousel.id}-${i}-${randomFilenameToken()}.png`,
      });
      renderedSlides.push({ heading: slide.heading, body: slide.body, imageUrl: url });
    }

    const ctaBuffer = await renderSlide({ heading: parsed.cta, body: '', backgroundColor, textColor });
    const { url: ctaImageUrl } = await storage.saveFile(ctaBuffer, {
      folder: 'carousels',
      filename: `carousel-cta-${carousel.id}-${randomFilenameToken()}.png`,
    });
    renderedSlides.push({ heading: parsed.cta, body: '', imageUrl: ctaImageUrl, isCta: true });

    await carousel.update({ status: 'completed', coverImageUrl, slides: renderedSlides });
    return carousel;
  } catch (err) {
    console.error('[carouselGeneration] rendering failed:', err);
    await carousel.update({ status: 'failed', errorMessage: err.message || 'Unknown error' });
    return carousel;
  }
};

const listCarousels = async (organizationId, userId) => {
  await assertMembership(organizationId, userId);
  return Carousel.findAll({ where: { organizationId }, order: [['createdAt', 'DESC']] });
};

const deleteCarousel = async (organizationId, userId, carouselId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const carousel = await Carousel.findOne({ where: { id: carouselId, organizationId } });
  if (!carousel) throw new AppError('Carousel not found.', 404, 'NOT_FOUND');
  await carousel.destroy();
};

module.exports = { generateCarousel, listCarousels, deleteCarousel };
