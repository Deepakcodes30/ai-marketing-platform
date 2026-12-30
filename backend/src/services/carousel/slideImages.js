// Product-led and lifestyle carousels: every picture slide gets its own direction and its own photograph. The real product photo is the IDENTITY
// reference for each one, never a background to crop. Words and graphics are drawn afterwards by render.js, so they are not part of the photograph.
const { PLACEMENTS, placementBlock } = require('../creativeDirection/placement');
const { buildManifest, referenceBlock, labelFor } = require('../creativeDirection/referenceManifest');

// editorial, data and list-like stories keep the shared continuous background
const GRAPHIC_LED = ['editorial', 'educational', 'data', 'list', 'comparison', 'contrarian'];
// slides whose content IS a graphic (two columns, a number, a checklist) stay drawn
const GRAPHIC_LAYOUTS = ['split_compare', 'big_stat', 'checklist'];
const PHOTO = ['photo_full', 'photo_split', 'closeup', 'before_after'];
const MODES = ['auto', 'per_slide', 'background'];

const BY_ROLE = {
  hook: ['stop the scroll with the product', 'hero'], problem: ['show the moment of need', 'contextual'], insight: ['reveal a detail worth noticing', 'close_up'],
  solution: ['show the product in use', 'human_interaction'], proof: ['show it belonging in real life', 'natural_scene'], step: ['show this step being done', 'human_interaction'],
  example: ['give a concrete everyday example', 'natural_scene'], tip: ['support the tip without competing with it', 'supporting'], comparison: ['set the product apart', 'supporting'],
  recap: ['bring the story together', 'natural_scene'], cta: ['invite action with clear room for the words', 'supporting'],
};
const ORDER = ['hero', 'human_interaction', 'close_up', 'natural_scene', 'contextual', 'supporting'];
const VIEWS = ['straight on at product height', 'three-quarter from the left', 'from directly above', 'low, looking slightly up', 'over the shoulder', 'three-quarter from the right'];

// plan.slideImagery === 'per_slide' decides everything else. Returns the mode to use for a fresh plan.
const chooseMode = (plan, { requested = 'auto', photoAvailable, enabled = true }) => {
  if (!photoAvailable || !enabled || requested === 'background') return 'background';
  if (requested === 'per_slide') return 'per_slide';
  // automatic: a graphic-led story keeps the background, unless it would crop the one photo more than once
  return GRAPHIC_LED.includes(plan.archetype) && plan.slides.filter((s) => PHOTO.includes(s.layout)).length <= 1 ? 'background' : 'per_slide';
};

// Adds the storyboard to the plan and turns picture slides into photo layouts. No two picture slides share a placement until all have been used.
const applyStoryboard = (plan) => {
  let used = [];
  let shot = 0;
  const storyboard = plan.slides.map((slide, i) => {
    const [purpose, preferred] = BY_ROLE[slide.role] || ['move the story forward', 'natural_scene'];
    const base = { index: i, role: slide.role, purpose, headline: slide.headline };
    if (GRAPHIC_LAYOUTS.includes(slide.layout)) return { ...base, needsImage: false, placement: null, view: null, setting: 'drawn graphic' };
    if (used.length === ORDER.length) used = [];
    const placement = used.includes(preferred) ? ORDER.find((p) => !used.includes(p)) : preferred;
    used.push(placement);
    const view = VIEWS[shot % VIEWS.length];
    shot += 1;
    return { ...base, needsImage: true, placement, view, setting: slide.visual };
  });
  const slides = plan.slides.map((s, i) => (storyboard[i].needsImage ? { ...s, layout: s.layout === 'photo_split' ? 'photo_split' : 'photo_full' } : s));
  return { ...plan, slides, slideImagery: 'per_slide', storyboard };
};

const buildSlideRequest = ({ plan, index, product, brand = {}, instruction }) => {
  const shot = plan.storyboard[index];
  const slide = plan.slides[index];
  const { used } = buildManifest([{ role: 'product_identity', buffer: product.buffer, mimeType: product.mimeType }]);
  const neighbour = (i, word) => (plan.storyboard[i] ? `The ${word} frame shows: ${plan.storyboard[i].setting}.` : '');
  const textZone = slide.layout === 'photo_split' ? undefined : { position: 'bottom', sizePercent: 40 };
  const prompt = [
    `One photorealistic commercial photograph: frame ${index + 1} of ${plan.slides.length} of a single campaign. Purpose of this frame: ${shot.purpose}.`,
    `This frame shows: ${shot.setting}`,
    `Campaign idea: ${plan.concept}. Shared look across all frames: ${plan.visualTheme || brand.visualStyle || 'consistent natural light and colour'}.${brand.colors?.length ? ` Brand accent colours, used in the setting only: ${brand.colors.join(', ')}.` : ''}`,
    placementBlock(shot.placement, { textZone }),
    slide.layout === 'photo_split' ? 'Keep the subject in the vertical middle: the top and bottom will be trimmed.' : '',
    `Viewpoint: ${shot.view}. Use a setting and composition clearly different from the other frames. ${neighbour(index - 1, 'previous')} ${neighbour(index + 1, 'next')}`.trim(),
    'Any person is an adult with natural anatomy, hands, skin and pose.',
    instruction ? `Change requested for this frame: ${instruction}` : '',
    'No headline, caption, watermark or added logo. The only text is what is printed on the real product.',
    referenceBlock(used),
  ].filter(Boolean).join('\n');
  return { prompt, aspectRatio: '1:1', referenceImages: used.map((e, i) => ({ buffer: e.buffer, mimeType: e.mimeType, label: labelFor(e, i) })) };
};

module.exports = { MODES, GRAPHIC_LED, PLACEMENTS, chooseMode, applyStoryboard, buildSlideRequest };
