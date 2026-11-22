// The typed request for one piece of content. The person's choices travel as separate fields (which product, which audience, which pillar, what for) instead of
// being written into one short `topic` sentence, so none of them can be cut off or misread. The backend turns ids into verified records here, always inside the
// person's own workspace, and the AI is given those records (see contextPack.service), never just a name.
const Joi = require('joi');
const { Product, ProductVariant, Persona, ContentPillar, ContentOpportunity } = require('../models');
const AppError = require('../errors/AppError');

const OBJECTIVES = {
  awareness: 'build awareness',
  engagement: 'spark engagement',
  conversion: 'drive sales or sign-ups',
  launch: 'announce a product launch',
  education: 'educate the audience',
  community: 'build community',
};

// The fields every generator accepts besides its own. All optional: an old caller that sends only a topic keeps working.
const requestFields = {
  productId: Joi.number().integer().positive().allow(null),
  personaId: Joi.number().integer().positive().allow(null),
  pillarId: Joi.number().integer().positive().allow(null),
  // a content opportunity the person picked from the engine's suggestions: the angle, insight and evidence the piece is built on
  opportunityId: Joi.number().integer().positive().allow(null),
  objective: Joi.string().valid(...Object.keys(OBJECTIVES)).allow('', null),
  tone: Joi.string().max(40).allow('', null),
  hookStyle: Joi.string().max(40).allow('', null),
  cta: Joi.string().max(80).allow('', null),
  // The person's own words about what they want: kept apart from the facts, and shown to the AI as direction, not as a business fact.
  direction: Joi.string().max(1000).allow('', null),
};

const clean = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();

// Pulls the typed fields out of any object (a request body, a calendar entry, a batch slot) into one plain request.
const pickRequest = (o = {}) => ({
  productId: o.productId ? Number(o.productId) : null,
  personaId: o.personaId ? Number(o.personaId) : null,
  pillarId: o.pillarId ? Number(o.pillarId) : null,
  opportunityId: o.opportunityId ? Number(o.opportunityId) : null,
  objective: OBJECTIVES[o.objective] ? o.objective : null,
  tone: clean(o.tone) || null,
  hookStyle: clean(o.hookStyle) || null,
  cta: clean(o.cta) || null,
  direction: clean(o.direction) || null,
  topic: clean(o.topic) || null,
  pillarName: clean(o.pillarName) || null,
  productName: clean(o.productName) || null,
});

// Loads what the request points at, scoped to the workspace. An id that is not in this workspace (deleted, or someone else's) is an error the person can read,
// not a silent fallback to "no product".
const resolveRequest = async (organizationId, input) => {
  const req = pickRequest(input);
  let product = null; let persona = null; let pillar = null; let opportunity = null;
  if (req.productId) {
    product = await Product.findOne({ where: { id: req.productId, organizationId }, include: [{ model: ProductVariant, as: 'variants' }] });
    if (!product) throw new AppError('The selected product no longer exists. Pick another one or none.', 404, 'NOT_FOUND');
  }
  if (req.personaId) {
    persona = await Persona.findOne({ where: { id: req.personaId, organizationId } });
    if (!persona) throw new AppError('The selected audience no longer exists. Pick another one.', 404, 'NOT_FOUND');
  }
  if (req.pillarId) {
    pillar = await ContentPillar.findOne({ where: { id: req.pillarId, organizationId } });
    if (!pillar) throw new AppError('The selected content pillar no longer exists. Pick another one.', 404, 'NOT_FOUND');
  }
  if (req.opportunityId) {
    opportunity = await ContentOpportunity.findOne({ where: { id: req.opportunityId, organizationId } });
    if (!opportunity) throw new AppError('The selected content idea no longer exists. Pick another one or none.', 404, 'NOT_FOUND');
  }
  return { ...req, product, persona, pillar, opportunity, pillarName: pillar ? pillar.name : req.pillarName };
};

module.exports = { OBJECTIVES, requestFields, pickRequest, resolveRequest };
