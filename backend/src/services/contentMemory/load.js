// Reads what the business has recently planned and published, as plain memory items. One workspace only. A read that fails gives an empty memory, never an error:
// generation must not depend on its own history being readable.
const { Op } = require('sequelize');
const { CalendarEntry, Carousel, CreativeBrief, ExternalPost } = require('../../models');
const env = require('../../config/env');
const { clean, hookShape, wordsOf } = require('./shape');

const loadMemory = async (organizationId, { excludeEntryIds = [] } = {}) => {
  const scan = env.contentMemory.scan;
  try {
    const where = { organizationId, status: { [Op.ne]: 'skipped' }, approvalStatus: { [Op.ne]: 'rejected' } };
    if (excludeEntryIds.length) where.id = { [Op.notIn]: excludeEntryIds };
    const [entries, carousels, briefs, externals] = await Promise.all([
      CalendarEntry.findAll({ where, order: [['id', 'DESC']], limit: scan }),
      Carousel.findAll({ where: { organizationId }, order: [['id', 'DESC']], limit: 15, attributes: ['topic', 'coverHeadline', 'cta', 'archetype', 'plan', 'createdAt'] }),
      CreativeBrief.findAll({ where: { organizationId }, order: [['id', 'DESC']], limit: 15, attributes: ['concept', 'visualDirection'] }),
      ExternalPost.findAll({ where: { organizationId }, order: [['publishedAt', 'DESC'], ['id', 'DESC']], limit: scan }),
    ]);
    const items = entries.map((e) => ({
      source: 'calendar', topic: clean(e.topic, 160), format: clean(e.format, 40), platform: clean(e.platform, 30), pillar: clean(e.pillarName, 60),
      hook: clean(e.hook, 160), cta: clean(e.cta, 100), concept: clean(e.contentConcept, 240), date: e.scheduledDate || null,
      at: e.scheduledDate ? new Date(e.scheduledDate).getTime() : 0,
    }));
    // a carousel made for a planned post repeats that post's topic: it adds its archetype to the entry instead of being listed twice
    for (const c of carousels) {
      // the carousel of a planned post was made from that post's topic, word for word
      const key = wordsOf(c.topic).join(' ');
      const twin = key && items.find((i) => wordsOf(i.topic).join(' ') === key);
      if (twin) { twin.archetype = twin.archetype || c.archetype; continue; }
      items.push({
        source: 'carousel', topic: clean(c.topic, 160), format: 'Carousel', platform: 'instagram', pillar: '', hook: clean(c.coverHeadline, 160), cta: clean(c.cta, 100),
        concept: clean(c.plan && c.plan.concept, 240), archetype: c.archetype, date: null, at: c.createdAt ? new Date(c.createdAt).getTime() : 0,
      });
    }
    // posts published elsewhere: their opening line is the hook and the text is the argument
    for (const x of externals) {
      items.push({
        source: 'external', topic: clean(x.topic, 160), format: '', platform: clean(x.platform, 30), pillar: '', hook: clean(x.topic, 160), cta: '', concept: clean(x.text, 240),
        date: x.publishedAt ? new Date(x.publishedAt).toISOString().slice(0, 10) : null, at: x.publishedAt ? new Date(x.publishedAt).getTime() : 0,
      });
    }
    items.sort((a, b) => (b.at || 0) - (a.at || 0));
    for (const i of items) i.shape = hookShape(i.hook);
    const visuals = briefs
      .map((b) => clean((b.visualDirection && b.visualDirection.scene) || b.concept, 200))
      .filter(Boolean);
    return { items, visuals };
  } catch (err) {
    console.error(JSON.stringify({ event: 'content_memory_load_failed', errorType: err && err.name }));
    return { items: [], visuals: [] };
  }
};

module.exports = { loadMemory };
