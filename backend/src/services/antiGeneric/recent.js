// What the business has already published, for the repetition check. Failing to read it never blocks generation: the check just runs without history.
const { Hook, Caption, Carousel } = require('../../models');

const LIMIT = 30;

const loadRecent = async (organizationId) => {
  try {
    const [hooks, captions, carousels] = await Promise.all([
      Hook.findAll({ where: { organizationId }, order: [['id', 'DESC']], limit: LIMIT, attributes: ['text'] }),
      Caption.findAll({ where: { organizationId }, order: [['id', 'DESC']], limit: LIMIT, attributes: ['text'] }),
      Carousel.findAll({ where: { organizationId }, order: [['id', 'DESC']], limit: 15, attributes: ['coverHeadline'] }),
    ]);
    return {
      hooks: [...hooks.map((h) => h.text), ...carousels.map((c) => c.coverHeadline)].filter(Boolean),
      captions: captions.map((c) => c.text).filter(Boolean),
    };
  } catch (err) {
    console.error(JSON.stringify({ event: 'anti_generic_recent_failed', errorType: err && err.name }));
    return { hooks: [], captions: [] };
  }
};

module.exports = { loadRecent, LIMIT };
