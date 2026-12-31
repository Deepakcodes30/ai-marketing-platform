// Product placement. Each option is a whole composition (six decisions), not an extra sentence. 'auto' is decided by fixed rules from context: no AI call.
const P = (framing, scale, position, environment, interaction) => ({ framing, scale, position, environment, interaction });
const PLACEMENTS = {
  hero: P('eye-level or slightly low angle, tight studio-style framing, shallow depth of field', 'large: about 50-70% of the frame height', 'centre or strong third, facing the camera with the label readable', 'a clean, simple set with few props and controlled directional light', 'none: the product stands alone on a surface with a true contact shadow'),
  natural_scene: P('three-quarter view from natural standing height, moderate depth of field', 'medium: about 25-40% of the frame height', 'on a surface where this object would really be left, on a third', 'a real, lived-in setting that suits the product, with a few believable props', 'none: it rests naturally in the scene and light and reflections match the room'),
  human_interaction: P('candid editorial framing, waist-up or closer, 50mm look', 'medium: clearly visible in the hands, about 20-35% of the frame', 'held or used near the focal point, label turned towards the camera', 'an everyday place where an adult would actually use it', 'one adult using or holding it naturally, correct hands and grip, not posing at the camera'),
  close_up: P('macro close-up, very shallow depth of field, raking light for texture', 'very large: the product fills 70-90% of the frame', 'slightly off centre, cropped only where no label or logo is cut', 'barely visible: soft tones and relevant surface detail', 'none, or fingertips only'),
  supporting: P('wider establishing shot', 'small: about 10-20% of the frame height, still sharp and recognisable', 'to one side on a lower third, leaving generous empty space', 'the setting and mood are the subject', 'none, or incidental'),
  contextual: P('wide environmental shot with depth: foreground, middle and background', 'small to medium: about 15-30% of the frame height', 'placed where the eye is led to it by light and lines', 'the moment or occasion the product belongs to, rich but uncluttered', 'adults may be present in the occasion; the product is part of it'),
};
const OPTIONS = ['auto', ...Object.keys(PLACEMENTS)];

const RULES = [
  // [weight, placement, reason, test]
  [1, 'hero', 'default', () => true],
  [3, 'supporting', 'banner formats need room for text', (c) => ['banner', 'thumbnail'].includes(c.creativeType)],
  [3, 'hero', 'a product creative is about the product', (c) => c.creativeType === 'product_creative'],
  [2, 'hero', 'ad creatives favour a clear product', (c) => c.creativeType === 'ad_creative'],
  [2, 'natural_scene', 'social posts favour a lived-in look', (c) => c.creativeType === 'social_post'],
  [1, 'human_interaction', 'tall format suits a person', (c) => c.aspectRatio === '9:16'],
  [2, 'natural_scene', 'food and drink sit naturally in a setting', (c) => /bever|drink|food|snack|grocery|coffee|tea/.test(c.category)],
  [3, 'close_up', 'beauty products benefit from texture detail', (c) => /beauty|cosmetic|skin|hair care|makeup|fragrance|jewel/.test(c.category)],
  [3, 'human_interaction', 'fashion is best shown worn or carried', (c) => /fashion|apparel|cloth|footwear|shoe|accessor|bag/.test(c.category)],
  [2, 'human_interaction', 'electronics read best in use', (c) => /electronic|gadget|audio|phone|wearable/.test(c.category)],
  [3, 'hero', 'sales objective', (c) => /\b(sale|offer|discount|buy|shop|launch|conversion)/.test(c.objective)],
  [3, 'contextual', 'awareness or story objective', (c) => /\b(awareness|brand story|story|lifestyle|season|summer|festive|party)/.test(c.objective)],
  [4, 'close_up', 'the objective is about detail', (c) => /\b(detail|texture|ingredient|craftsmanship|quality)/.test(c.objective)],
  [2, 'human_interaction', 'the audience is defined by an activity', (c) => /fitness|runner|commuter|travel|student|parent|professional/.test(c.audience)],
  [8, 'human_interaction', 'the request asks for a person', (c) => /\b(held|holding|wearing|using|person|woman|man|model|hands?)\b/.test(c.request)],
  [8, 'close_up', 'the request asks for a close-up', (c) => /close[- ]?up|macro/.test(c.request)],
  [10, 'human_interaction', 'a model reference was supplied', (c) => c.hasModelReference],
];

// -> { score: {placement: points}, why: {placement: [reasons]} }. Shared by single images and carousel slides.
const scorePlacements = (context = {}) => {
  const c = {
    creativeType: context.creativeType, aspectRatio: context.aspectRatio, hasModelReference: !!context.hasModelReference,
    category: String(context.category || '').toLowerCase(), objective: String(context.objective || '').toLowerCase(),
    audience: String(context.audience || '').toLowerCase(), request: String(context.request || '').toLowerCase(),
  };
  const score = {};
  const why = {};
  for (const [weight, placement, reason, test] of RULES) {
    if (!test(c)) continue;
    score[placement] = (score[placement] || 0) + weight;
    (why[placement] = why[placement] || []).push(reason);
  }
  if (context.textZone) { // room must be left for a headline
    score.close_up = (score.close_up || 0) - 4;
    score.supporting = (score.supporting || 0) + 1;
    (why.supporting = why.supporting || []).push('space is reserved for text');
  }
  return { score, why };
};

const decide = (context) => {
  const { score, why } = scorePlacements(context);
  const [chosen] = Object.keys(score).sort((a, b) => score[b] - score[a]);
  return { chosen, reasons: why[chosen] || [] };
};

const resolvePlacement = (requested, context) => (PLACEMENTS[requested]
  ? { requested, chosen: requested, reasons: ['chosen by you'] }
  : { requested: 'auto', ...decide(context) });

const placementBlock = (chosen, { textZone } = {}) => {
  const s = PLACEMENTS[chosen];
  const lines = [
    `PRODUCT PLACEMENT: ${chosen.replace(/_/g, ' ')}. Compose the whole picture around this.`,
    `Camera framing: ${s.framing}.`, `Product scale: ${s.scale}.`, `Product position: ${s.position}.`, `Environment: ${s.environment}.`, `Interaction: ${s.interaction}.`,
  ];
  if (textZone) lines.push(`Keep the ${textZone.position} ${textZone.sizePercent}% of the frame calm and empty; the product and any person stay outside it.`);
  return lines.join('\n');
};

module.exports = { PLACEMENTS, OPTIONS, scorePlacements, decide, resolvePlacement, placementBlock };
