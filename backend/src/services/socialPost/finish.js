// The last two stages of a social post: TYPOGRAPHY/LAYOUT and QUALITY CHECK.
//
// The image model is told to leave a calm zone and draw no text. This module then looks at the picture it actually got back, draws the real headline in that
// zone with Sharp (so spelling, font and alignment are exact), adds only as much shading as the picture needs for readable text, and reports what it found.
// Pure apart from Sharp: no database, no network.
const sharp = require('sharp');
const { TYPE, stackText, escapeXml } = require('../carousel/render');

const MIN_EDGE = 256;
const MIN_CONTRAST = 4.5;
const MAX_SCRIM = 0.75;
const GRID = 64; // the zone is sampled on a GRID x GRID lattice
const ASPECT_TOLERANCE = 0.03;
const BUSY_SPREAD = 0.2; // luminance standard deviation above which the "calm" zone is not calm
const BUSY_DETAIL = 0.06; // mean luminance change between neighbouring samples above which it is not calm either (fine texture, edges)
const DARK_TEXT = '#111111';

const ratioOf = (aspect) => { const [w, h] = String(aspect || '1:1').split(':').map(Number); return w > 0 && h > 0 ? w / h : 1; };
const lin = (v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const lumOf = (r, g, b) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
const contrast = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

// ------------------------------------------------------------------ the picture itself

// Fatal problems (the caller may ask the model again): not an image, too small, or blank.
const inspectBase = async (buffer) => {
  let meta;
  try { meta = await sharp(buffer).metadata(); } catch (err) { return { ok: false, issues: ['invalid_image'] }; }
  if (!meta.width || !meta.height) return { ok: false, issues: ['invalid_image'] };
  if (Math.min(meta.width, meta.height) < MIN_EDGE) return { ok: false, issues: ['too_small'], width: meta.width, height: meta.height };
  const stats = await sharp(buffer).stats();
  const flat = stats.channels.slice(0, 3).every((c) => c.stdev < 3);
  if (flat) return { ok: false, issues: ['blank_image'], width: meta.width, height: meta.height };
  return { ok: true, issues: [], width: meta.width, height: meta.height };
};

// A provider that returns a different shape than asked is cropped from the centre to the requested one.
const conformAspect = async (buffer, aspectRatio, { width, height }) => {
  const want = ratioOf(aspectRatio); const have = width / height;
  if (Math.abs(have / want - 1) <= ASPECT_TOLERANCE) return { buffer, cropped: false, width, height };
  let w = width; let h = height;
  if (have > want) w = Math.round(height * want); else h = Math.round(width / want);
  const out = await sharp(buffer).extract({ left: Math.floor((width - w) / 2), top: Math.floor((height - h) / 2), width: w, height: h }).png().toBuffer();
  return { buffer: out, cropped: true, width: w, height: h };
};

// ------------------------------------------------------------------ the text zone

// The reserved zone as a rectangle, and the box the text may use inside it. The bottom-right corner is kept clear for the logo.
const zoneRects = (zone, W, H) => {
  const s = Math.min(45, Math.max(25, Number(zone && zone.sizePercent) || 35)) / 100;
  const position = ['left', 'right', 'top', 'bottom'].includes(zone && zone.position) ? zone.position : 'left';
  const margin = Math.round(Math.min(W, H) * 0.07);
  let rect;
  if (position === 'left') rect = { x: 0, y: 0, w: Math.round(W * s), h: H };
  else if (position === 'right') rect = { x: W - Math.round(W * s), y: 0, w: Math.round(W * s), h: H };
  else if (position === 'top') rect = { x: 0, y: 0, w: W, h: Math.round(H * s) };
  else rect = { x: 0, y: H - Math.round(H * s), w: W, h: Math.round(H * s) };
  const logoW = Math.round(W * 0.2); const logoH = Math.round(H * 0.16);
  const text = { x: rect.x + margin, y: rect.y + margin, w: rect.w - margin * 1.5, h: rect.h - margin * 2 };
  if (position === 'bottom') text.w -= logoW;
  if (position === 'right') text.h -= logoH;
  text.w = Math.max(80, Math.round(text.w)); text.h = Math.max(80, Math.round(text.h));
  return { position, rect, text, margin, fraction: s };
};

// Luminance of the zone on a coarse lattice, point-sampled (not averaged) so fine detail shows up as the extremes it really is.
const sampleZone = async (buffer, rect) => {
  const { data, info } = await sharp(buffer).extract({ left: rect.x, top: rect.y, width: rect.w, height: rect.h }).resize(GRID, GRID, { fit: 'fill', kernel: 'nearest' }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const px = [];
  for (let i = 0; i < info.width * info.height; i += 1) px.push([data[i * 3], data[i * 3 + 1], data[i * 3 + 2]]);
  return px;
};

const spreadOf = (px) => {
  const ls = px.map(([r, g, b]) => lumOf(r, g, b));
  const mean = ls.reduce((a, v) => a + v, 0) / ls.length;
  return { mean, spread: Math.sqrt(ls.reduce((a, v) => a + (v - mean) ** 2, 0) / ls.length) };
};

// How much fine detail the zone has: the mean luminance change between neighbouring samples.
const detailOf = (px) => {
  const n = Math.round(Math.sqrt(px.length)); const L = px.map(([r, g, b]) => lumOf(r, g, b));
  let sum = 0; let count = 0;
  for (let y = 0; y < n; y += 1) for (let x = 0; x < n; x += 1) {
    if (x + 1 < n) { sum += Math.abs(L[y * n + x] - L[y * n + x + 1]); count += 1; }
    if (y + 1 < n) { sum += Math.abs(L[y * n + x] - L[(y + 1) * n + x]); count += 1; }
  }
  return count ? sum / count : 0;
};

// The smallest shading (0 to MAX_SCRIM) under which `text` keeps MIN_CONTRAST against all but the extreme 2 percent of the zone.
const scrimFor = (px, textIsLight) => {
  const scrimC = textIsLight ? 0 : 255; const textL = textIsLight ? 1 : lumOf(17, 17, 17);
  for (let a = 0; a <= MAX_SCRIM + 1e-9; a += 0.05) {
    const ls = px.map(([r, g, b]) => lumOf(r * (1 - a) + scrimC * a, g * (1 - a) + scrimC * a, b * (1 - a) + scrimC * a)).sort((x, y) => x - y);
    const worst = textIsLight ? ls[ls.length - 1 - Math.floor(ls.length * 0.02)] : ls[Math.floor(ls.length * 0.02)];
    const c = contrast(textL, worst);
    if (c >= MIN_CONTRAST) return { alpha: Number(a.toFixed(2)), contrast: Number(c.toFixed(2)), ok: true };
  }
  const a = MAX_SCRIM;
  const ls = px.map(([r, g, b]) => lumOf(r * (1 - a) + scrimC * a, g * (1 - a) + scrimC * a, b * (1 - a) + scrimC * a)).sort((x, y) => x - y);
  const worst = textIsLight ? ls[ls.length - 1 - Math.floor(ls.length * 0.02)] : ls[Math.floor(ls.length * 0.02)];
  return { alpha: a, contrast: Number(contrast(textL, worst).toFixed(2)), ok: false };
};

// Free-text typography direction from the brief -> one of the renderer's type families.
const typeFamilyFor = (headlineStyle = '') => {
  const t = String(headlineStyle).toLowerCase();
  if (/condensed|impact|poster|stencil/.test(t)) return 'condensed_impact';
  if (/serif|editorial|elegant|classic|didone/.test(t) && !/sans[\s-]?serif/.test(t)) return 'editorial_serif';
  if (/light|thin|clean|minimal|airy/.test(t)) return 'clean_sans';
  return 'bold_sans';
};
const anchorFor = (alignment = '') => (/center|centre/i.test(alignment) ? 'middle' : 'start');

// ------------------------------------------------------------------ drawing

// Draws the headline (and optional line under it) into the zone. Returns { buffer, quality }.
const finishPost = async ({ baseBuffer, aspectRatio, zone, typography = {}, brandColors = [], headline, subline }) => {
  const meta = await sharp(baseBuffer).metadata();
  const W = meta.width; const H = meta.height;
  const g = zoneRects(zone, W, H);
  const px = await sampleZone(baseBuffer, g.rect);
  const { spread } = spreadOf(px);
  const detail = detailOf(px);

  const quality = {
    passed: true, issues: [], notes: [],
    zone: { position: g.position, sizePercent: Math.round(g.fraction * 100), spread: Number(spread.toFixed(3)), detail: Number(detail.toFixed(3)) },
    aspect: { requested: aspectRatio, actual: `${W}:${H}` },
  };
  if (spread > BUSY_SPREAD || detail > BUSY_DETAIL) quality.notes.push('busy_text_zone');

  if (!headline) { quality.notes.push('no_text_requested'); return { buffer: baseBuffer, quality }; }

  const light = scrimFor(px, true); const dark = scrimFor(px, false);
  // prefer the option that needs less shading; white wins a tie (it also survives a lossy re-share better)
  const useLight = light.alpha <= dark.alpha;
  const pick = useLight ? light : dark;
  const fill = useLight ? '#FFFFFF' : DARK_TEXT;
  if (!pick.ok) { quality.passed = false; quality.issues.push('text_unreadable'); }

  const type = TYPE[typeFamilyFor(typography.headlineStyle)];
  const anchor = anchorFor(typography.alignment);
  const minSide = Math.min(W, H);
  const x = anchor === 'middle' ? g.text.x + g.text.w / 2 : g.text.x;
  // size is limited so the longest word fits on a line: a word is only ever broken when even the smallest size cannot hold it
  const longest = (t) => String(t || '').split(/\s+/).reduce((m, w) => Math.max(m, w.length), 1);
  const headMin = Math.round(minSide * 0.032); const bodyMin = Math.round(minSide * 0.022);
  const headMax = Math.max(headMin, Math.min(Math.round(minSide * 0.095), Math.floor(g.text.w / (longest(headline) * type.heading.charW))));
  const bodyMax = Math.max(bodyMin, Math.min(Math.round(minSide * 0.036), Math.floor(g.text.w / (longest(subline) * type.body.charW))));
  if (g.text.w / (longest(headline) * type.heading.charW) < headMin) quality.notes.push('long_word_broken');
  const stacked = stackText({
    headline, body: subline || '', type,
    region: { width: g.text.w, top: g.text.y, bottom: g.text.y + g.text.h },
    headMax, headMin, bodyMax, bodyMin,
    fill, anchor, x, align: 'center',
  });
  if (stacked.head.truncated) { quality.passed = false; quality.issues.push('headline_truncated'); }

  // shading: solid across the zone, fading out over the next stretch of the picture, so there is no hard edge
  const scrimC = useLight ? '0,0,0' : '255,255,255';
  const horizontal = g.position === 'left' || g.position === 'right';
  const fade = Math.round((horizontal ? W : H) * 0.12);
  let grad; let rectSvg;
  if (pick.alpha > 0) {
    const R = g.rect;
    const ext = { x: R.x, y: R.y, w: R.w, h: R.h };
    if (g.position === 'left') ext.w += fade; if (g.position === 'right') { ext.x -= fade; ext.w += fade; }
    if (g.position === 'top') ext.h += fade; if (g.position === 'bottom') { ext.y -= fade; ext.h += fade; }
    const total = horizontal ? ext.w : ext.h; const solid = ((horizontal ? R.w : R.h) / total) * 100;
    const [x1, y1, x2, y2] = g.position === 'left' ? [0, 0, 1, 0] : g.position === 'right' ? [1, 0, 0, 0] : g.position === 'top' ? [0, 0, 0, 1] : [0, 1, 0, 0];
    grad = `<linearGradient id="s" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"><stop offset="0%" stop-color="rgb(${scrimC})" stop-opacity="${pick.alpha}"/><stop offset="${solid.toFixed(1)}%" stop-color="rgb(${scrimC})" stop-opacity="${pick.alpha}"/><stop offset="100%" stop-color="rgb(${scrimC})" stop-opacity="0"/></linearGradient>`;
    rectSvg = `<rect x="${ext.x}" y="${ext.y}" width="${ext.w}" height="${ext.h}" fill="url(#s)"/>`;
  }

  // a short rule in a brand colour, only when it is visible against the shaded zone
  let accent = '';
  const bgL = spreadOf(px.map(([r, gg, b]) => { const a = pick.alpha; const c = useLight ? 0 : 255; return [r * (1 - a) + c * a, gg * (1 - a) + c * a, b * (1 - a) + c * a]; })).mean;
  const accentColor = (brandColors || []).find((c) => /^#[0-9a-f]{6}$/i.test(c) && contrast(lumOf(...[1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16))), bgL) >= 3);
  if (accentColor && stacked.startY >= g.rect.y + 30) {
    const ax = anchor === 'middle' ? x - 36 : x;
    accent = `<rect x="${ax}" y="${Math.round(stacked.startY - 20)}" width="72" height="6" rx="3" fill="${escapeXml(accentColor)}"/>`;
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><defs>${grad || ''}</defs>${rectSvg || ''}${accent}${stacked.svg}</svg>`;
  const buffer = await sharp(baseBuffer).composite([{ input: Buffer.from(svg), top: 0, left: 0 }]).png().toBuffer();

  Object.assign(quality, {
    textColor: fill, scrimAlpha: pick.alpha, contrast: pick.contrast, headlineSize: stacked.head.size, truncated: !!stacked.head.truncated,
    typeFamily: typeFamilyFor(typography.headlineStyle),
  });
  return { buffer, quality };
};

module.exports = { inspectBase, conformAspect, zoneRects, sampleZone, spreadOf, detailOf, scrimFor, typeFamilyFor, anchorFor, finishPost, MIN_CONTRAST, MAX_SCRIM, BUSY_SPREAD };
