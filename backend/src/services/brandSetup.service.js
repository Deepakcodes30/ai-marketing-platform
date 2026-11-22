const {
  BrandProfile,
  BrandVoiceProfile,
  Product,
  ContentPillar,
  Persona,
  CustomerLanguageReport,
  Competitor,
  MarketingGoal,
} = require('../models');
const { currentGoalWhere } = require('../utils/goalStatus.util');
const { assertMembership } = require('./organizationAccess.service');
const { currentMarketing, currentContent } = require('./strategy.service');

const getSetupStatus = async (organizationId, userId) => {
  await assertMembership(organizationId, userId);

  const [
    brandProfile,
    brandVoice,
    productCount,
    pillarCount,
    personaCount,
    customerLanguageReport,
    competitorCount,
    contentStrategy,
    marketingStrategy,
    goalCount,
  ] = await Promise.all([
    BrandProfile.findOne({ where: { organizationId } }),
    BrandVoiceProfile.findOne({ where: { organizationId } }),
    Product.count({ where: { organizationId } }),
    ContentPillar.count({ where: { organizationId } }),
    Persona.count({ where: { organizationId } }),
    CustomerLanguageReport.findOne({ where: { organizationId } }),
    Competitor.count({ where: { organizationId } }),
    currentContent(organizationId),
    currentMarketing(organizationId),
    MarketingGoal.count({ where: { organizationId, ...currentGoalWhere() } }),
  ]);

  return {
    items: [
      { key: 'brandProfile', label: 'Brand Profile', description: 'Name, mission, positioning, and visual identity.', complete: !!brandProfile, href: '/settings?view=brand' },
      { key: 'brandVoice', label: 'Brand Voice', description: 'Tone, words to use and avoid, writing rules.', complete: !!brandVoice, href: '/brand-voice' },
      { key: 'products', label: 'Products', description: 'Your real product catalogue - grounds every generated image and video.', complete: productCount > 0, count: productCount, href: '/settings?view=products' },
      { key: 'contentPillars', label: 'Content Pillars', description: 'The recurring themes your content plans rotate through.', complete: pillarCount > 0, count: pillarCount, href: '/content-pillars' },
      { key: 'personas', label: 'Personas', description: "Who you're actually writing to - demographics, pain points, motivations.", complete: personaCount > 0, count: personaCount, href: '/settings?view=personas' },
      { key: 'customerLanguage', label: 'Customer Language', description: 'Real phrases and objections from real customer feedback - import straight from your Inbox, or add manually.', complete: !!customerLanguageReport, href: '/settings?view=language' },
      { key: 'competitors', label: 'Competitors', description: "Who you're up against, and how you compare.", complete: competitorCount > 0, count: competitorCount, href: '/settings?view=competitors' },
      { key: 'contentStrategy', label: 'Content Strategy', description: 'Your overall content approach and direction.', complete: !!contentStrategy, href: '/strategy' },
      { key: 'marketingStrategy', label: 'Marketing Strategy', description: 'Positioning, channels, and messaging - grounds every AI-generated plan.', complete: !!marketingStrategy, href: '/strategy' },
      { key: 'marketingGoals', label: 'Marketing Goals', description: 'Real, trackable targets for your marketing.', complete: goalCount > 0, count: goalCount, href: '/marketing-goals' },
    ],
  };
};

module.exports = { getSetupStatus };
