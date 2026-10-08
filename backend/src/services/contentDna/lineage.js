// Where a published post CAME FROM: the planned calendar entry, the hook, the carousel or picture, the creative brief and the opportunity behind it - so the result can be
// traced back to the choices that produced it. A post that was published by hand has no lineage; it is still tagged from its own caption and media.
const { CalendarEntry, ContentBatchItem, Hook, Carousel, Creative, CreativeBrief, ContentOpportunity, LearningApplication } = require('../../models');

const STEERING_TARGET = 'content_dna_entry';

const resolve = async (post) => {
  const lineage = { entry: null, item: null, hook: null, carousel: null, creative: null, brief: null, opportunity: null, productName: null, steered: false };
  if (!post.calendarEntryId) return lineage;
  const orgId = post.organizationId;
  lineage.entry = await CalendarEntry.findOne({ where: { id: post.calendarEntryId, organizationId: orgId } });
  if (!lineage.entry) return lineage;
  lineage.item = await ContentBatchItem.findOne({ where: { calendarEntryId: lineage.entry.id, organizationId: orgId }, order: [['id', 'DESC']] });
  if (lineage.item) {
    if (lineage.item.hookId) lineage.hook = await Hook.findOne({ where: { id: lineage.item.hookId, organizationId: orgId } });
    if (lineage.item.carouselId) lineage.carousel = await Carousel.findOne({ where: { id: lineage.item.carouselId, organizationId: orgId } });
    if (lineage.item.creativeId) lineage.creative = await Creative.findOne({ where: { id: lineage.item.creativeId, organizationId: orgId } });
  }
  if (lineage.creative && lineage.creative.creativeBriefId) lineage.brief = await CreativeBrief.findOne({ where: { id: lineage.creative.creativeBriefId, organizationId: orgId } });
  if (lineage.carousel && lineage.carousel.opportunityId) lineage.opportunity = await ContentOpportunity.findOne({ where: { id: lineage.carousel.opportunityId, organizationId: orgId } });
  lineage.productName = (lineage.creative && lineage.creative.productName) || null;
  lineage.steered = (await LearningApplication.count({ where: { organizationId: orgId, targetType: STEERING_TARGET, targetId: lineage.entry.id } })) > 0;
  return lineage;
};

// What is stored with the performance row: ids only, never content.
const summary = (lineage) => ({
  calendarEntryId: lineage.entry ? lineage.entry.id : null, batchItemId: lineage.item ? lineage.item.id : null, hookId: lineage.hook ? lineage.hook.id : null,
  carouselId: lineage.carousel ? lineage.carousel.id : null, creativeId: lineage.creative ? lineage.creative.id : null, briefId: lineage.brief ? lineage.brief.id : null,
  opportunityId: lineage.opportunity ? lineage.opportunity.id : null, steered: !!lineage.steered,
});

module.exports = { resolve, summary, STEERING_TARGET };
