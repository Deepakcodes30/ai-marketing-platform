const {
  Organization,
  BrandProfile,
  BrandVoiceProfile,
  Product,
  ProductVariant,
  WebsiteImport,
  ContentPillar,
  Persona,
  CustomerLanguageReport,
  Competitor,
  CompetitorReport,
  MarketingGoal,
  MarketingGoalCheckin,
  MarketingStrategy,
} = require('../models');
const { assertMembership } = require('./organizationAccess.service');
const AppError = require('../errors/AppError');

const MAX_PRODUCTS_IN_CONTEXT = 20;
const MAX_PERSONAS_IN_CONTEXT = 5;

const METRIC_LABELS = {
  revenue: 'Revenue',
  customers: 'Customers',
  leads: 'Leads',
  roas: 'ROAS',
  cac: 'CAC',
  website_traffic: 'Website traffic',
  social_growth: 'Social growth',
  engagement: 'Engagement',
};

// This is the ONE place "everything the AI knows about this business" gets
// assembled — every generation feature in the app should call buildContext()
// + formatContextAsText() as its sole source of business context, rather
// than separately re-fetching brand voice, personas, customer language,
// competitors, etc. itself. Consolidating it here (instead of scattering
// duplicate fetch-and-summarize logic across a dozen generation services)
// means every feature automatically gets richer/more current context the
// moment a new table is added here, with zero changes needed elsewhere.
const buildContext = async (organizationId) => {
  const organization = await Organization.findByPk(organizationId);
  if (!organization) throw new AppError('Workspace not found.', 404, 'NOT_FOUND');

  const brandProfile = await BrandProfile.findOne({ where: { organizationId } });
  const brandVoice = await BrandVoiceProfile.findOne({ where: { organizationId } });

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

  const contentPillars = await ContentPillar.findAll({ where: { organizationId } });

  const personas = await Persona.findAll({
    where: { organizationId },
    limit: MAX_PERSONAS_IN_CONTEXT,
    order: [['createdAt', 'DESC']],
  });

  const latestCustomerLanguageReport = await CustomerLanguageReport.findOne({
    where: { organizationId },
    order: [['createdAt', 'DESC']],
  });

  const competitors = await Competitor.findAll({
    where: { organizationId },
    include: [
      { model: CompetitorReport, as: 'reports', separate: true, limit: 1, order: [['createdAt', 'DESC']] },
    ],
  });

  const activeGoals = await MarketingGoal.findAll({
    where: { organizationId },
    include: [
      { model: MarketingGoalCheckin, as: 'checkins', separate: true, limit: 1, order: [['recordedAt', 'DESC']] },
    ],
  });

  const latestStrategy = await MarketingStrategy.findOne({
    where: { organizationId },
    order: [['createdAt', 'DESC']],
  });

  return {
    organization,
    brandProfile,
    brandVoice,
    products,
    latestImport,
    contentPillars,
    personas,
    latestCustomerLanguageReport,
    competitors,
    activeGoals,
    latestStrategy,
  };
};

const formatContextAsText = ({
  organization,
  brandProfile,
  brandVoice,
  products,
  latestImport,
  contentPillars,
  personas,
  latestCustomerLanguageReport,
  competitors,
  activeGoals,
  latestStrategy,
}) => {
  const lines = [];

  // --- Core identity ---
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
    if (brandProfile.targetCustomer) lines.push(`Target customer: ${brandProfile.targetCustomer}`);
    if (brandProfile.positioning) lines.push(`Positioning: ${brandProfile.positioning}`);
    if (brandProfile.usp) lines.push(`USP: ${brandProfile.usp}`);
    if (brandProfile.competitors) lines.push(`Known competitors (self-reported): ${brandProfile.competitors}`);
  }

  // --- Brand voice: the single source of truth for tone/words/rules,
  // consolidated here instead of being split across Brand Profile too ---
  if (brandVoice) {
    lines.push('\nBrand voice:');
    if (brandVoice.wordsToUse?.length) lines.push(`- Words to use: ${brandVoice.wordsToUse.join(', ')}`);
    if (brandVoice.wordsToAvoid?.length) lines.push(`- Words to avoid: ${brandVoice.wordsToAvoid.join(', ')}`);
    if (brandVoice.sentenceStyle) lines.push(`- Sentence style: ${brandVoice.sentenceStyle}`);
    if (brandVoice.emotionalTone) lines.push(`- Emotional tone: ${brandVoice.emotionalTone}`);
    if (brandVoice.formattingRules?.length) lines.push(`- Formatting rules: ${brandVoice.formattingRules.join('; ')}`);
    if (brandVoice.alwaysRules?.length) lines.push(`- Always: ${brandVoice.alwaysRules.join('; ')}`);
    if (brandVoice.neverRules?.length) lines.push(`- Never: ${brandVoice.neverRules.join('; ')}`);
  }

  // --- Products ---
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

  // --- Website import extras (FAQs, promises, existing copy) ---
  if (latestImport?.extractedData) {
    const d = latestImport.extractedData;
    if (d.brandMessaging) lines.push(`\nBrand messaging/tagline (from website): ${d.brandMessaging}`);
    if (d.existingMarketingCopy?.length) {
      lines.push(`Existing marketing copy (from website): ${d.existingMarketingCopy.join(' | ')}`);
    }
    if (d.faqs?.length) lines.push(`Known FAQs: ${d.faqs.map((f) => f.question).join('; ')}`);
    if (d.customerPromises?.length) lines.push(`Customer promises: ${d.customerPromises.join('; ')}`);
  }

  // --- Content pillars ---
  if (contentPillars.length > 0) {
    lines.push(`\nContent pillars (${contentPillars.length}):`);
    contentPillars.forEach((p) => {
      lines.push(`- ${p.name}: ${p.objective || 'no stated objective'}`);
    });
  }

  // --- Personas ---
  if (personas.length > 0) {
    lines.push(`\nCustomer personas (${personas.length}):`);
    personas.forEach((p) => {
      const goals = p.goals?.length ? `goals: ${p.goals.join(', ')}` : null;
      const pains = p.painPoints?.length ? `pain points: ${p.painPoints.join(', ')}` : null;
      const detail = [goals, pains].filter(Boolean).join('; ');
      lines.push(`- ${p.name}${detail ? ` — ${detail}` : ''}`);
    });
  }

  // --- Customer language (real customer voice) ---
  if (latestCustomerLanguageReport?.analyzedData) {
    const d = latestCustomerLanguageReport.analyzedData;
    lines.push('\nReal customer language (from reviews/feedback analysis):');
    if (d.commonProblems?.length) lines.push(`- Common problems: ${d.commonProblems.join('; ')}`);
    if (d.commonPhrases?.length) lines.push(`- Common phrases customers use: ${d.commonPhrases.join(', ')}`);
    if (d.desiredOutcomes?.length) lines.push(`- Desired outcomes: ${d.desiredOutcomes.join('; ')}`);
    if (d.objections?.length) lines.push(`- Objections: ${d.objections.join('; ')}`);
    if (d.positiveThemes?.length) lines.push(`- Positive themes: ${d.positiveThemes.join('; ')}`);
    if (d.negativeThemes?.length) lines.push(`- Negative themes: ${d.negativeThemes.join('; ')}`);
  }

  // --- Competitors ---
  const competitorsWithReports = competitors.filter((c) => c.reports?.length > 0);
  if (competitorsWithReports.length > 0) {
    lines.push(`\nCompetitors analyzed (${competitorsWithReports.length}):`);
    competitorsWithReports.forEach((c) => {
      const r = c.reports[0].analyzedData;
      lines.push(
        `- ${c.name}: positioning — ${r.positioningSummary || 'n/a'}; offers — ${(r.offers || []).join(', ') || 'n/a'}`
      );
    });
  }

  // --- Active marketing goals ---
  if (activeGoals.length > 0) {
    lines.push(`\nActive marketing goals (${activeGoals.length}):`);
    activeGoals.forEach((g) => {
      const latest = g.checkins?.[0];
      const progress = latest ? `, currently at ${latest.actualValue}` : ', no progress logged yet';
      lines.push(
        `- ${METRIC_LABELS[g.metric] || g.metric}: target ${g.targetValue}${g.targetDate ? ` by ${g.targetDate}` : ''}${progress}`
      );
    });
  }

  if (latestStrategy?.strategy) {
    const s = latestStrategy.strategy;
    lines.push(`\nReal marketing strategy already decided for this business (goal: "${latestStrategy.goal}"):`);
    if (s.positioning) lines.push(`- Positioning: ${s.positioning}`);
    if (s.targetAudience) lines.push(`- Target audience: ${s.targetAudience}`);
    if (s.channels?.length) lines.push(`- Channels: ${s.channels.join(', ')}`);
    if (s.contentStrategy) lines.push(`- Content strategy: ${s.contentStrategy}`);
    if (s.advertisingStrategy) lines.push(`- Advertising strategy: ${s.advertisingStrategy}`);
  }

  return lines.join('\n');
};

const getContext = async (organizationId, userId) => {
  await assertMembership(organizationId, userId);
  const context = await buildContext(organizationId);
  return formatContextAsText(context);
};

module.exports = { buildContext, formatContextAsText, getContext };
