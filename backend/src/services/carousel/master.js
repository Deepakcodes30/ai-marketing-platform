// MASTER COMPOSITION: one generated picture for the whole carousel, cut into slides.
//
// The image model is asked for ONE picture (a background/environment with no text and no product). It is resized to a grid of slide-sized cells and sliced, so
// neighbouring slides in a row share their edge pixel for pixel. Typography is never part of the picture: the renderer lays real text on top of each slice.
//
// Why a grid and not one long strip: image models only return a handful of aspect ratios (see image/capabilities), none anywhere near 6:1. A grid of
// 3 columns turns a 5-9 slide carousel into 3:2 or 1:1, which they do return. The price is that a swipe from the last cell of a row to the first cell of the
// next row is not continuous (the planner knows this: those seams are listed in plan.continuity and bridged with the shared boundary shapes).
//
// Pure except generateMaster, which is the only function that calls the image provider.
const sharp = require('sharp');
const { textOn, contrastRatio } = require('./storyPlan');
const { treat, mix, SIZE } = require('./render');
const { ARCHETYPES } = require('./archetypes');

const FALLBACK_RATIOS = ['1:1', '3:4', '4:3', '9:16', '16:9'];
const MIN_MASTER_EDGE = 256;
const COLUMN_CHOICES = [2, 3, 4];

const ratioOf = (str) => { const [a, b] = String(str).split(':').map(Number); return a / b; };

// Picks the grid (columns x rows) for n slides: the one whose shape the provider can return exactly, with the most continuous swipes.
// If no grid matches exactly, the nearest supported shape is used and the picture is cropped to fit (cropFraction says by how much).
const chooseGrid = (n, supportedRatios) => {
  const ratios = supportedRatios && supportedRatios.length ? supportedRatios : FALLBACK_RATIOS;
  const options = COLUMN_CHOICES.map((cols) => {
    const rows = Math.ceil(n / cols);
    const shape = cols / rows;
    const nearest = ratios.reduce((best, r) => (Math.abs(Math.log(ratioOf(r) / shape)) < Math.abs(Math.log(ratioOf(best) / shape)) ? r : best), ratios[0]);
    const distance = Math.abs(Math.log(ratioOf(nearest) / shape));
    return { cols, rows, shape, requestedAspect: nearest, exact: distance < 0.01, continuous: n - rows, empty: cols * rows - n, distance };
  });
  const exact = options.filter((o) => o.exact);
  const pool = exact.length ? exact : options;
  pool.sort((a, b) => (exact.length ? 0 : Math.round(a.distance * 1000) - Math.round(b.distance * 1000)) || b.continuous - a.continuous || a.empty - b.empty || b.cols - a.cols);
  const best = pool[0];
  const r = ratioOf(best.requestedAspect);
  return { cols: best.cols, rows: best.rows, exact: best.exact, requestedAspect: best.requestedAspect, cropFraction: Number((1 - Math.min(r, best.shape) / Math.max(r, best.shape)).toFixed(3)) };
};

const cellOf = (index, grid) => ({ col: index % grid.cols, row: Math.floor(index / grid.cols) });

// For every swipe: do the two slides share an edge in the master?
const continuityMap = (grid, n) => {
  const seams = [];
  for (let i = 0; i < n - 1; i += 1) seams.push({ from: i + 1, to: i + 2, continuous: cellOf(i, grid).row === cellOf(i + 1, grid).row });
  return { seams, continuous: seams.filter((s) => s.continuous).length, total: seams.length };
};

// How much of the plan's primary colour must cover the picture so the text is readable on ANY picture the model could return: the worst case is a picture as
// light as possible under light text, or as dark as possible under dark text. The scrim is uniform, so it does not break continuity between slides.
const scrimAlpha = (primary) => {
  const fg = textOn(primary);
  const worst = fg === '#FFFFFF' ? '#FFFFFF' : '#000000';
  for (let a = 0.5; a <= 0.92; a += 0.02) {
    if (contrastRatio(fg, mix(primary, worst, 1 - a)) >= 4.5) return Number(a.toFixed(2));
  }
  return 0.92;
};

const BACKDROP_HINT = {
  editorial: 'soft natural light, a calm out-of-focus lifestyle environment with gentle depth',
  storytelling: 'an atmospheric setting whose light and mood change gradually across the picture, like a scene unfolding',
  founder_pov: 'warm, human, softly lit out-of-focus interior, no people',
  list: 'abstract layered shapes and gentle texture with an orderly rhythm',
};

const buildMasterPrompt = ({ plan, grid }) => {
  const ds = plan.designSystem;
  const hint = BACKDROP_HINT[plan.archetype] || 'soft abstract light, shapes and texture';
  return [
    `Create ONE continuous background picture. It will be cut into a ${grid.cols} by ${grid.rows} grid of equal square tiles for the slides of an Instagram carousel, so it must read as a single unbroken scene: shapes, light and texture flow across the whole frame and across where the tiles meet.`,
    `Mood and setting: ${plan.visualTheme}. Style: ${hint}.`,
    `Colour palette: ${ds.primaryColor}, ${ds.secondaryColor} and ${ds.accentColor}. Keep it harmonious with these.`,
    'Make it soft and slightly out of focus, with large calm areas and low contrast detail, because text will be laid over it. No sharp focal subject.',
    'Do NOT include any text, letters, numbers, logos, watermarks, people, faces or products anywhere in the picture.',
  ].join(' ');
};

// Fine grain over the whole picture hides the softness of an enlarged image. It is one tile the size of a slide, stitched so its edges match, so every slide
// gets the same grain and neighbouring slides stay continuous.
let grainTile;
const grain = async () => {
  if (!grainTile) {
    const svg = `<svg width="${SIZE}" height="${SIZE}" xmlns="http://www.w3.org/2000/svg"><filter id="g" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" seed="7" stitchTiles="stitch"/><feColorMatrix type="saturate" values="0"/></filter><rect width="100%" height="100%" filter="url(#g)" opacity="0.16"/></svg>`;
    grainTile = await sharp(Buffer.from(svg)).png().toBuffer();
  }
  return grainTile;
};

// Resizes the master to the grid canvas and cuts it into n slide-sized pieces, row by row.
const sliceMaster = async (masterBuffer, grid, n, { imageTreatment = 'natural', primary = '#5B4FE5' } = {}) => {
  const width = grid.cols * SIZE;
  const height = grid.rows * SIZE;
  const pipeline = sharp(masterBuffer).rotate().resize(width, height, { fit: 'cover', position: 'centre', kernel: 'lanczos3' });
  const treated = await treat(pipeline, imageTreatment, primary).removeAlpha().png().toBuffer();
  const canvas = await sharp(treated).composite([{ input: await grain(), tile: true, blend: 'overlay' }]).png().toBuffer();

  const slices = [];
  for (let i = 0; i < n; i += 1) {
    const { col, row } = cellOf(i, grid);
    slices.push(await sharp(canvas).extract({ left: col * SIZE, top: row * SIZE, width: SIZE, height: SIZE }).png().toBuffer());
  }
  return { slices, width, height };
};

const withTimeout = (promise, ms) => {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => { timer = setTimeout(() => reject(Object.assign(new Error('The background picture took too long.'), { aiSafeMessage: true })), ms); }),
  ]).finally(() => clearTimeout(timer));
};

// Asks the image provider for the master picture. Throws on any problem (provider error, timeout, not an image, too small): the caller falls back to the
// shared graphics, so a carousel never fails because its background did.
const generateMaster = async ({ plan, imageProvider, timeoutMs }) => {
  const grid = chooseGrid(plan.slides.length, imageProvider.capabilities && imageProvider.capabilities.exactAspectRatios);
  const buffer = await withTimeout(
    imageProvider.generateImage({ prompt: buildMasterPrompt({ plan, grid }), aspectRatio: grid.requestedAspect, referenceImages: [], exactAspect: true, operation: 'carouselMaster' }),
    timeoutMs
  );
  const meta = await sharp(buffer).metadata(); // throws if this is not an image at all
  if (!meta.width || !meta.height || Math.min(meta.width, meta.height) < MIN_MASTER_EDGE) throw Object.assign(new Error('The background picture was too small to use.'), { aiSafeMessage: true });
  return { buffer, grid, received: { width: meta.width, height: meta.height } };
};

const wantsBackdrop = (archetypeKey, explicit) => (explicit === undefined || explicit === null ? !!(ARCHETYPES[archetypeKey] && ARCHETYPES[archetypeKey].backdrop) : !!explicit);

module.exports = { chooseGrid, continuityMap, cellOf, scrimAlpha, buildMasterPrompt, sliceMaster, generateMaster, wantsBackdrop, withTimeout };
