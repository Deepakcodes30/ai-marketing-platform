const { Organization, BrandProfile, Product, ProductVariant, WebsiteImport } = require('../models');
const { assertMembership } = require('./organizationAccess.service');
const AppError = require('../errors/AppError');

const MAX_PRODUCTS_IN_CONTEXT = 20;

const buildContext = async (organizationId) => {
  const organization = await Organization.findByPk(organizationId);
  if (!organization) throw new AppError('Workspace not found.', 404, 'NOT_FOUND');

  const brandProfile = await BrandProfile.findOne({ where: { organizationId } });
  const products = await Product.findAll({
    where: { organizationId },
    include: [{ model: ProductVariant, as: 'variants' }],
    limit: MAX_PRODUCTS_IN_CONTEXT,
    order: [['createdAt', 'DESC']],
  });
  const latestImport = await WebsiteImport.findOne({
    where: { organizationId },
    order: [['createdAt', 'DESC']],
  });

  return { organization, brandProfile, products, latestImport };
};

// This is the one place "everything the AI knows about this business" gets
// assembled into text. Every future AI feature (content generation,
// strategy, ads, etc.) should call buildContext() + formatContextAsText()
// and prepend the result to its own system prompt, rather than querying
// Organization/BrandProfile/Product itself.
const formatContextAsText = ({ organization, brandProfile, products, latestImport }) => {
  const lines = [];

  lines.push(`Business: ${organization.name} (${organization.industry}, ${organization.country})`);
  lines.push(`Business type: ${organization.businessType}, stage: ${organization.businessStage}`);
  if (organization.description) lines.push(`Description: ${organization.description}`);
  if (organization.targetMarket) lines.push(`Target market: ${organization.targetMarket}`);

  if (brandProfile) {
    if (brandProfile.name) lines.push(`Brand name: ${brandProfile.name}`);
    if (brandProfile.description) lines.push(`Brand description: ${brandProfile.description}`);
    if (brandProfile.mission) lines.push(`Mission: ${brandProfile.mission}`);
    if (brandProfile.vision) lines.push(`Vision: ${brandProfile.vision}`);
    if (brandProfile.values?.length) lines.push(`Values: ${brandProfile.values.join(', ')}`);
    if (brandProfile.toneOfVoice?.length) lines.push(`Tone of voice: ${brandProfile.toneOfVoice.join(', ')}`);
    if (brandProfile.toneNotes) lines.push(`Tone notes: ${brandProfile.toneNotes}`);
    if (brandProfile.targetCustomer) lines.push(`Target customer: ${brandProfile.targetCustomer}`);
    if (brandProfile.positioning) lines.push(`Positioning: ${brandProfile.positioning}`);
    if (brandProfile.usp) lines.push(`USP: ${brandProfile.usp}`);
    if (brandProfile.competitors) lines.push(`Known competitors: ${brandProfile.competitors}`);
    if (brandProfile.alwaysRules?.length) lines.push(`Always: ${brandProfile.alwaysRules.join('; ')}`);
    if (brandProfile.neverRules?.length) lines.push(`Never: ${brandProfile.neverRules.join('; ')}`);
  }

  if (products.length > 0) {
    lines.push(`\nProducts (${products.length}):`);
    products.forEach((p) => {
      const variantNote = p.variants?.length ? ` [${p.variants.length} variant(s)]` : '';
      const priceNote = p.price != null ? `, price ${p.price}` : '';
      const uspNote = p.usp ? ` — USP: ${p.usp}` : '';
      lines.push(`- ${p.name}${p.category ? ` (${p.category})` : ''}${priceNote}${variantNote}${uspNote}`);
    });
  } else {
    lines.push('\nNo products have been added to the catalogue yet.');
  }

  if (latestImport?.extractedData) {
    const d = latestImport.extractedData;
    if (d.faqs?.length) lines.push(`\nKnown FAQs: ${d.faqs.map((f) => f.question).join('; ')}`);
    if (d.customerPromises?.length) lines.push(`Customer promises: ${d.customerPromises.join('; ')}`);
  }

  return lines.join('\n');
};

const getContext = async (organizationId, userId) => {
  await assertMembership(organizationId, userId);
  const context = await buildContext(organizationId);
  return formatContextAsText(context);
};

module.exports = { buildContext, formatContextAsText, getContext };
