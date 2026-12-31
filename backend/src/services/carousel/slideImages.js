// Product-led and lifestyle carousels: every picture slide gets its own direction and its own photograph. The real product photo is the IDENTITY
// reference for each one, never a background to crop. Words and graphics are drawn afterwards by render.js, so they are not part of the photograph.
const { PLACEMENTS, placementBlock, scorePlacements } = require('../creativeDirection/placement');
const { canComposite, SPOTS, BASE_Y, SIZE, SPLIT_BASE_Y, SPLIT_HEIGHT } = require('./composite');
const { buildManifest, referenceBlock, labelFor } = require('../creativeDirection/referenceManifest');

// editorial, data and list-like stories keep the shared continuous background
const GRAPHIC_LED = ['editorial', 'educational', 'data', 'list', 'comparison', 'contrarian'];
// Every planned layout is kept. These are typography or data designs, so they are drawn, not photographed; the rest get pictures of their own.
const GRAPHIC_LAYOUTS = ['split_compare', 'big_stat', 'checklist', 'statement', 'quote', 'numbered', 'cta_card', 'poster'];
const PHOTO = ['photo_full', 'photo_split', 'closeup', 'before_after'];
const MODES = ['auto', 'per_slide', 'background'];

// role -> [what the frame is for, the placement the story suggests first, a good second]
const BY_ROLE = {
  hook: ['stop the scroll with the product', 'hero', 'contextual'], problem: ['show the moment of need', 'contextual', 'natural_scene'], insight: ['reveal a detail worth noticing', 'close_up', 'hero'],
  solution: ['show the product in use', 'human_interaction', 'natural_scene'], proof: ['show it belonging in real life', 'natural_scene', 'human_interaction'], step: ['show this step being done', 'human_interaction', 'close_up'],
  example: ['give a concrete everyday example', 'natural_scene', 'contextual'], tip: ['support the tip without competing with it', 'supporting', 'natural_scene'], comparison: ['set the product apart', 'supporting', 'hero'],
  recap: ['bring the story together', 'natural_scene', 'contextual'], cta: ['invite action with clear room for the words', 'supporting', 'hero'],
};
const ORDER = ['hero', 'human_interaction', 'close_up', 'natural_scene', 'contextual', 'supporting'];
// camera views that work for each placement, best first
const VIEWS = {
  hero: ['straight on at product height', 'low, looking slightly up', 'three-quarter from the left'],
  close_up: ['straight on at product height', 'from directly above', 'three-quarter from the right'],
  human_interaction: ['over the shoulder', 'three-quarter from the left', 'straight on at chest height'],
  natural_scene: ['three-quarter from the right', 'from directly above', 'from seated eye level'],
  contextual: ['wide, from standing height', 'low, through the foreground', 'from a slightly raised angle'],
  supporting: ['three-quarter from the left', 'wide, from standing height', 'from directly above'],
};
const ROLE_FIRST = 4; // the story role leads; product, objective and audience context can outweigh it
const ROLE_SECOND = 2;

// The best placement for one slide: its role, the campaign context and what this slide's own description asks for. None repeats until all are used.
const choosePlacement = (slide, context, used) => {
  const [, first, second] = BY_ROLE[slide.role] || [null, 'natural_scene', 'hero'];
  // campaign fit counts double: it is what makes one brand's carousel differ from another's. Room for words is asked for in the image prompt instead.
  const common = { aspectRatio: '1:1', request: slide.visual };
  const { score: asked } = scorePlacements(common);
  const { score: all, why } = scorePlacements({ ...common, ...context });
  const score = Object.fromEntries(ORDER.map((p) => [p, (asked[p] || 0) + 2 * ((all[p] || 0) - (asked[p] || 0))]));
  score[first] = (score[first] || 0) + ROLE_FIRST;
  score[second] = (score[second] || 0) + ROLE_SECOND;
  const free = ORDER.filter((p) => !used.includes(p));
  const placement = free.sort((a, b) => (score[b] || 0) - (score[a] || 0))[0];
  const reasons = [...(placement === first || placement === second ? [`suits the ${slide.role} slide`] : []), ...(why[placement] || []).filter((r) => r !== 'default')];
  return { placement, reasons: reasons.length ? reasons : ['adds variety'] };
};

// plan.slideImagery === 'per_slide' decides everything else. Returns the mode to use for a fresh plan.
const chooseMode = (plan, { requested = 'auto', photoAvailable, enabled = true }) => {
  if (!photoAvailable || !enabled || requested === 'background') return 'background';
  if (requested === 'per_slide') return 'per_slide';
  // automatic: a graphic-led story keeps the background, unless it would crop the one photo more than once
  return GRAPHIC_LED.includes(plan.archetype) && plan.slides.filter((s) => PHOTO.includes(s.layout)).length <= 1 ? 'background' : 'per_slide';
};

// Adds the storyboard to the plan and turns picture slides into photo layouts. No two picture slides share a placement until all have been used.
// Which of the extra references belong on which slide. Style guides them all; a person only slides with a person; a scene only the wider shots; a layout only the cover.
const PERSON_PLACEMENTS = ['human_interaction', 'natural_scene', 'contextual'];
const appliesTo = (role, shot) => ({
  model_identity: !!shot.person,
  scene: PERSON_PLACEMENTS.includes(shot.placement) || shot.index === 0,
  layout: shot.index === 0,
})[role] ?? true;

// The references one slide is sent: the product first, then what applies, within the model's limit. `leftOut` says what applied but did not fit.
const referencesFor = (shot, product, extras = []) => {
  const { used, manifest } = buildManifest([{ role: 'product_identity', ...product }, ...extras.filter((e) => appliesTo(e.role, shot))]);
  return { used, leftOut: manifest.filter((m) => !m.included).map((m) => ({ role: m.role, reason: m.excludedReason })) };
};

const applyStoryboard = (plan, { roles = [], cutout = false, context = {} } = {}) => {
  let used = [];
  const views = [];
  const storyboard = plan.slides.map((slide, i) => {
    const [purpose] = BY_ROLE[slide.role] || ['move the story forward'];
    const base = { index: i, role: slide.role, layout: slide.layout, purpose, headline: slide.headline };
    if (GRAPHIC_LAYOUTS.includes(slide.layout)) return { ...base, needsImage: false, placement: null, view: null, setting: 'drawn graphic' };
    if (used.length === ORDER.length) used = [];
    const picked = slide.layout === 'closeup' ? { placement: 'close_up', reasons: ['the planned layout is a close-up'] } : choosePlacement(slide, context, used); // the layout already says how close
    const { placement, reasons } = picked;
    if (!used.includes(placement)) used.push(placement);
    const view = VIEWS[placement].find((v) => !views.includes(v)) || VIEWS[placement][0];
    views.push(view);
    return { ...base, needsImage: true, pictures: slide.layout === 'before_after' ? 2 : 1, placement, why: reasons, view, setting: slide.visual };
  });
  if (roles.includes('model_identity')) {
    const pictures = storyboard.filter((s) => s.needsImage);
    pictures.forEach((s) => { s.person = PERSON_PLACEMENTS.includes(s.placement); });
    // the same person should carry the story: at least two slides
    for (const s of pictures) if (pictures.filter((x) => x.person).length < 2 && s.placement !== 'close_up') s.person = true;
  }
  for (const shot of storyboard.filter((s) => s.needsImage)) {
    const { used, leftOut } = referencesFor(shot, {}, roles.map((role) => ({ role })));
    Object.assign(shot, { uses: used.map((u) => u.role), leftOut });
  }
  // with a transparent product picture, slides where the product stands alone get the real artwork placed in a generated scene
  if (cutout) storyboard.forEach((s, i) => { if (canComposite(s) && ['photo_full', 'photo_split'].includes(plan.slides[i].layout)) s.composite = true; });
  return { ...plan, slideImagery: 'per_slide', storyboard, context };
};

const briefLine = (c = {}) => [c.category && `Product category: ${c.category}.`, c.objective && `Campaign objective: ${c.objective}.`, c.audience && `Audience to appeal to: ${c.audience}.`].filter(Boolean).join(' ');

const buildSlideRequest = ({ plan, index, product, references = [], brand = {}, instruction }) => {
  const shot = plan.storyboard[index];
  const slide = plan.slides[index];
  const { used } = referencesFor(shot, { buffer: product.buffer, mimeType: product.mimeType }, references);
  const has = (role) => used.some((u) => u.role === role);
  let composition = placementBlock(shot.placement, { textZone: ['photo_split', 'before_after'].includes(slide.layout) ? undefined : { position: 'bottom', sizePercent: 40 } });
  if (has('model_identity')) {
    composition = composition.replace(/^Interaction: .*$/m, 'Interaction: the person in the MODEL IDENTITY picture uses or holds the product naturally, with a new pose and expression for this frame.');
  }
  const neighbour = (i, word) => (plan.storyboard[i] ? `The ${word} frame shows: ${plan.storyboard[i].setting}.` : '');
  const prompt = [
    `One photorealistic commercial photograph: frame ${index + 1} of ${plan.slides.length} of a single campaign. Purpose of this frame: ${shot.purpose}.`,
    `This frame shows: ${shot.setting}`,
    briefLine(plan.context),
    `Campaign idea: ${plan.concept}. Shared look across all frames: ${plan.visualTheme || brand.visualStyle || 'consistent natural light and colour'}.${brand.colors?.length ? ` Brand accent colours, used in the setting only: ${brand.colors.join(', ')}.` : ''}`,
    composition,
    ['photo_split', 'before_after'].includes(slide.layout) ? '' : 'Fit the whole product within the top 60% of the frame, above the words. This overrides the scale above if they disagree.',
    has('scene') ? 'Set this in the place shown in the SCENE picture, seen from this frame\'s own viewpoint. Do not reproduce that picture.' : '',
    'Keep the whole product and any logo inside the frame with a clear margin on every side.',
    slide.layout === 'before_after' ? `This is the AFTER half of a before-and-after slide: ${slide.compare?.rightText || ''} Keep the product in the upper middle; the lower 45% is calm, for words.` : '',
    `Viewpoint: ${shot.view}. Use a setting and composition clearly different from the other frames. ${neighbour(index - 1, 'previous')} ${neighbour(index + 1, 'next')}`.trim(),
    'Any person is an adult with natural anatomy, hands, skin and pose.',
    instruction ? `Change requested for this frame: ${instruction}` : '',
    'No headline, caption, watermark or added logo. The only text is what is printed on the real product.',
    referenceBlock(used),
  ].filter(Boolean).join('\n');
  // the shape is sent as the model's own setting, not only as words. A split slide's picture area is wide (1080x560), so it asks for the nearest wide shape.
  const aspectRatio = slide.layout === 'photo_split' ? '16:9' : slide.layout === 'before_after' ? '9:16' : '1:1';
  return { prompt, aspectRatio, exactAspect: true, referenceImages: used.map((e, i) => ({ buffer: e.buffer, mimeType: e.mimeType, label: labelFor(e, i) })) };
};

// The 'before' half: the moment without the product, so no product picture is sent.
const buildBeforeRequest = ({ plan, index, references = [], brand = {}, instruction }) => {
  const shot = plan.storyboard[index];
  const { used } = buildManifest(references.filter((r) => r.role === 'brand_style'));
  const prompt = [
    'One photorealistic photograph: the BEFORE half of a before-and-after slide.',
    `Show this moment: ${plan.slides[index].compare?.leftText || shot.setting}`,
    `Setting: ${shot.setting}. Ignore any product mentioned there.`,
    `Shared look across the campaign: ${plan.visualTheme || brand.visualStyle || 'consistent natural light and colour'}. Keep the lower 45% calm, for words.`,
    instruction ? `Change requested for this frame: ${instruction}` : '',
    'No product, packaging, logo or text. Any person is an adult with natural anatomy.',
    referenceBlock(used),
  ].filter(Boolean).join('\n');
  return { prompt, aspectRatio: '9:16', exactAspect: true, referenceImages: used.map((e, i) => ({ buffer: e.buffer, mimeType: e.mimeType, label: labelFor(e, i) })) };
};

// The scene alone, for compositing: the product is NOT sent, so the model cannot draw its own version of it.
const buildSceneRequest = ({ plan, index, references = [], brand = {}, instruction }) => {
  const shot = plan.storyboard[index];
  const { used } = buildManifest(references.filter((r) => r.role !== 'product_identity' && r.role !== 'model_identity' && appliesTo(r.role, shot)));
  const spot = SPOTS[shot.placement];
  const split = plan.slides[index].layout === 'photo_split';
  const prompt = [
    `One photorealistic commercial background photograph: frame ${index + 1} of ${plan.slides.length} of a single campaign. It will have a real product photographed into it afterwards.`,
    `Setting: ${shot.setting}. Ignore any product mentioned there.`,
    `Shared look across all frames: ${plan.visualTheme || brand.visualStyle || 'consistent natural light and colour'}.`,
    `Leave a clear, flat, level surface seen from the front at about ${split ? Math.round((SPLIT_BASE_Y / SPLIT_HEIGHT) * 100) : Math.round((BASE_Y / SIZE) * 100)}% of the way down the frame, empty around ${Math.round(spot.x * 100)}% across, with nothing in the space above that spot.`,
    split ? 'Soft light from the front-left.' : 'Soft light from the front-left. The lower 40% is calm and uncluttered for a headline.',
    instruction ? `Change requested for this frame: ${instruction}` : '',
    'Absolutely NO product, bottle, can, box, packaging, logo, text or people anywhere in the picture.',
    referenceBlock(used),
  ].filter(Boolean).join('\n');
  return { prompt, aspectRatio: split ? '16:9' : '1:1', exactAspect: true, referenceImages: used.map((e, i) => ({ buffer: e.buffer, mimeType: e.mimeType, label: labelFor(e, i) })) };
};

module.exports = { buildBeforeRequest, buildSceneRequest, MODES, GRAPHIC_LED, PLACEMENTS, chooseMode, applyStoryboard, referencesFor, buildSlideRequest };
