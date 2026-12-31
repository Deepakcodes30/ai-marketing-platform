// Renders a validated story plan into slide images, in-process with Sharp (no image-model call, so it works whatever the image provider is doing).
//
// What makes the frames one piece rather than separate slides:
//   - one design system (palette, type, image treatment, graphic language) applied to every frame
//   - shared graphics drawn on ONE wide canvas (the width of the whole carousel) and cropped per frame, so lines run across frames and shapes sit on the
//     boundary between two frames (the half you see on frame 2 is the other half of the shape on frame 1)
//   - the product photo pans across the carousel (each photo frame is a different crop of the same wide image)
//   - transitions are drawn: a swipe cue, a boundary shape, or nothing
//   - a progress bar on every frame
// buildSlideSvg is pure (plan in, SVG text out) so layout can be tested without rendering; renderCarousel does the pixels.
require('../../utils/fonts.util').ensureBundledFonts(); // slide text is drawn with the bundled fonts, so it looks the same on every server
const sharp = require('sharp');
const { textOn, accentOn, seedOf, PHOTO_LAYOUTS } = require('./storyPlan');
const { ARCHETYPES } = require('./archetypes');

const SIZE = 1080;
const { BASE_Y } = require('./composite');
const MARGIN = 84;
const TEXT_TOP = 120;
const TEXT_BOTTOM = SIZE - 150;
const TEXT_WIDTH = SIZE - 2 * MARGIN;
const PAN_STEP = 80;
const SPLIT_PHOTO_HEIGHT = 560;

const SANS = "Inter, 'Helvetica Neue', Arial, 'DejaVu Sans', sans-serif";
const SERIF = "Georgia, 'Noto Serif', 'DejaVu Serif', 'Times New Roman', serif";
// charW is the average glyph width as a fraction of the font size. It is deliberately generous: overestimating makes text wrap early and shrink, which is
// safe; underestimating makes it run off the frame.
// The smallest text any frame may carry: 32px on the 1080 frame is about 11.6px on a 390px-wide phone, the least that stays comfortably readable.
const READABLE = 32;
const TYPE = {
  bold_sans: { heading: { family: SANS, weight: 800, charW: 0.6, spacing: -0.5 }, body: { family: SANS, weight: 400, charW: 0.56 } },
  clean_sans: { heading: { family: SANS, weight: 600, charW: 0.58, spacing: 0 }, body: { family: SANS, weight: 400, charW: 0.56 } },
  editorial_serif: { heading: { family: SERIF, weight: 700, charW: 0.58, spacing: 0 }, body: { family: SANS, weight: 400, charW: 0.56 } },
  condensed_impact: { heading: { family: SANS, weight: 900, charW: 0.74, spacing: -1, upper: true }, body: { family: SANS, weight: 500, charW: 0.56 } },
};

const escapeXml = (str = '') => String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');

// ------------------------------------------------------------------ text fitting

// Greedy wrap; a single word longer than a line is broken rather than left to run off the frame.
const wrap = (text, maxChars) => {
  const limit = Math.max(4, maxChars);
  const lines = [];
  let current = '';
  const push = () => { if (current) lines.push(current); current = ''; };
  for (const word of String(text || '').split(/\s+/).filter(Boolean)) {
    let w = word;
    while (w.length > limit) { push(); lines.push(w.slice(0, limit)); w = w.slice(limit); }
    if (!current) current = w;
    else if (current.length + 1 + w.length <= limit) current = `${current} ${w}`;
    else { push(); current = w; }
  }
  push();
  return lines;
};

// Largest size (down to minSize) at which the text fits the box. At the minimum, lines that still do not fit are cut and the last one gets an ellipsis, so
// nothing is ever drawn outside its box.
const fitText = ({ text, width, maxHeight, maxSize, minSize, lineHeight = 1.18, charW }) => {
  for (let size = maxSize; size >= minSize; size -= 2) {
    const lines = wrap(text, Math.floor(width / (size * charW)));
    const height = lines.length * size * lineHeight;
    if (height <= maxHeight) return { size, lines, height, truncated: false };
  }
  const size = minSize;
  const all = wrap(text, Math.floor(width / (size * charW)));
  const maxLines = Math.max(1, Math.floor(maxHeight / (size * lineHeight)));
  const lines = all.slice(0, maxLines);
  const truncated = all.length > maxLines;
  if (truncated) lines[lines.length - 1] = `${lines[lines.length - 1].replace(/[\s.,;:!?-]+$/, '').slice(0, Math.max(1, Math.floor(width / (size * charW)) - 1))}…`;
  return { size, lines, height: lines.length * size * lineHeight, truncated };
};

// ------------------------------------------------------------------ colour + randomness

const hexToRgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const mix = (a, b, t) => {
  const A = hexToRgb(a); const B = hexToRgb(b);
  return `#${A.map((v, i) => Math.round(v + (B[i] - v) * t).toString(16).padStart(2, '0')).join('')}`.toUpperCase();
};
const rng = (seed) => () => { let t = (seed += 0x6D2B79F5); t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

// ------------------------------------------------------------------ shared graphics (wide coordinates: 0 .. n * SIZE)

const graphicsLayer = (language, n, color, seed) => {
  if (language === 'none') return '';
  const rand = rng(seed);
  const out = [];
  const wideW = n * SIZE;
  if (language === 'thin_lines') {
    out.push(`<line x1="0" y1="74" x2="${wideW}" y2="74" stroke="${color}" stroke-opacity="0.28" stroke-width="3"/>`);
    out.push(`<line x1="0" y1="${SIZE - 112}" x2="${wideW}" y2="${SIZE - 112}" stroke="${color}" stroke-opacity="0.28" stroke-width="3"/>`);
    for (let k = 0; k < n; k += 1) {
      const x = (k + 0.15 + rand() * 0.7) * SIZE;
      out.push(`<line x1="${x}" y1="0" x2="${x + 160}" y2="${SIZE}" stroke="${color}" stroke-opacity="0.12" stroke-width="2"/>`);
    }
  } else if (language === 'geometric_shapes') {
    for (let k = 0; k < n * 2; k += 1) {
      const x = rand() * wideW; const y = rand() * SIZE; const s = 120 + rand() * 220;
      out.push(k % 2 ? `<circle cx="${x.toFixed(0)}" cy="${y.toFixed(0)}" r="${(s / 2).toFixed(0)}" fill="${color}" fill-opacity="0.09"/>`
        : `<rect x="${x.toFixed(0)}" y="${y.toFixed(0)}" width="${s.toFixed(0)}" height="${s.toFixed(0)}" rx="18" fill="${color}" fill-opacity="0.08" transform="rotate(${(rand() * 40 - 20).toFixed(0)} ${x.toFixed(0)} ${y.toFixed(0)})"/>`);
    }
  } else if (language === 'dots') {
    for (let k = 0; k < n; k += 1) {
      const x0 = rand() * wideW; const y0 = 60 + rand() * (SIZE - 360);
      for (let r = 0; r < 4; r += 1) for (let c = 0; c < 6; c += 1) out.push(`<circle cx="${(x0 + c * 30).toFixed(0)}" cy="${(y0 + r * 30).toFixed(0)}" r="5" fill="${color}" fill-opacity="0.22"/>`);
    }
  } else if (language === 'rings') {
    for (let k = 0; k <= n; k += 1) {
      const x = k * SIZE; const y = rand() * SIZE;
      for (const r of [150, 220, 290]) out.push(`<circle cx="${x}" cy="${y.toFixed(0)}" r="${r}" fill="none" stroke="${color}" stroke-opacity="0.15" stroke-width="3"/>`);
    }
  }
  return out.join('');
};

// ------------------------------------------------------------------ layout

const backgroundSvg = (style, bg, fg, accent) => {
  if (style === 'gradient') {
    const end = mix(bg, fg, 0.16);
    return `<defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${bg}"/><stop offset="1" stop-color="${end}"/></linearGradient></defs><rect width="${SIZE}" height="${SIZE}" fill="url(#bg)"/>`;
  }
  if (style === 'soft_glow') {
    return `<defs><radialGradient id="bg" cx="0.8" cy="0.15" r="0.9"><stop offset="0" stop-color="${mix(bg, accent, 0.28)}"/><stop offset="1" stop-color="${bg}"/></radialGradient></defs><rect width="${SIZE}" height="${SIZE}" fill="url(#bg)"/>`;
  }
  return `<rect width="${SIZE}" height="${SIZE}" fill="${bg}"/>`;
};

const textLines = ({ lines, x, y, size, lineHeight = 1.18, font, fill, anchor = 'start', italic = false, upper = false }) =>
  lines.map((line, i) => `<text x="${x}" y="${Math.round(y + size * 0.82 + i * size * lineHeight)}" font-family="${font.family}" font-size="${size}" font-weight="${font.weight}"${italic ? ' font-style="italic"' : ''} letter-spacing="${font.spacing || 0}" fill="${fill}" text-anchor="${anchor}">${escapeXml(upper ? line.toUpperCase() : line)}</text>`).join('');

// Places the headline and body as one block inside [top, bottom], vertically `align`ed. The headline gets first claim on the space; the body takes what is left.
const stackText = ({ headline, body, type, region, headMax, headMin, bodyMax, bodyMin, fill, anchor, x, align = 'center', italic = false }) => {
  const width = region.width;
  const regionH = region.bottom - region.top;
  const gap = body ? 32 : 0;
  const hf = type.heading;
  const head = fitText({ text: hf.upper ? headline.toUpperCase() : headline, width, maxHeight: Math.floor(regionH * (body ? 0.62 : 1)), maxSize: headMax, minSize: headMin, charW: hf.charW });
  const bodyBox = Math.max(0, regionH - head.height - gap);
  const bd = body && bodyBox >= bodyMin * 1.4
    ? fitText({ text: body, width, maxHeight: bodyBox, maxSize: bodyMax, minSize: bodyMin, lineHeight: 1.32, charW: type.body.charW })
    : null;
  const total = head.height + (bd ? gap + bd.height : 0);
  const startY = align === 'bottom' ? region.bottom - total : align === 'top' ? region.top : region.top + (regionH - total) / 2;
  let svg = textLines({ lines: head.lines, x, y: startY, size: head.size, font: hf, fill, anchor, italic });
  if (bd) svg += textLines({ lines: bd.lines, x, y: startY + head.height + gap, size: bd.size, lineHeight: 1.32, font: type.body, fill, anchor });
  return { svg, startY, total, head, body: bd };
};

const effectiveLayout = (slide, hasPhoto) => (!hasPhoto && PHOTO_LAYOUTS.includes(slide.layout) ? 'statement' : slide.layout);

// layouts that sit on the carousel's flat background (a colour, or the master picture's slice under a scrim)
const FLAT_LAYOUTS = ['statement', 'numbered', 'quote', 'cta_card', 'poster', 'checklist', 'big_stat', 'split_compare'];
// layouts drawn over a photograph: white text, light progress bar
const DARK_BASE_LAYOUTS = ['photo_full', 'closeup', 'before_after'];
const CLOSEUP_ZOOM = 2.2;
const CLOSEUP_FOCUS = [[0.5, 0.5], [0.25, 0.3], [0.75, 0.7], [0.7, 0.25], [0.3, 0.75]];

// Which boundary shapes exist in the whole carousel: one on the edge after every frame whose transition is shape_continues.
const boundaryShapes = (plan, accentFor) => plan.slides
  .map((s, k) => (s.transition === 'shape_continues' && k < plan.slides.length - 1 ? { k, x: (k + 1) * SIZE, y: k % 2 === 0 ? 96 : SIZE - 96 } : null))
  .filter(Boolean)
  .map((b) => `<circle cx="${b.x}" cy="${b.y}" r="64" fill="${accentFor}"/>`).join('');

const pill = ({ x, y, text, right = false }) => {
  const w = Math.round(text.length * 30 * 0.7 + 52);
  const left = right ? x - w : x;
  return `<rect x="${left}" y="${y}" width="${w}" height="54" rx="27" fill="#000000" fill-opacity="0.6"/><text x="${left + w / 2}" y="${y + 37}" font-family="${SANS}" font-size="32" font-weight="800" letter-spacing="1" fill="#FFFFFF" text-anchor="middle">${escapeXml(text.toUpperCase())}</text>`;
};

const buildSlideSvg = ({ plan, index, hasPhoto, masterAlpha }) => {
  const n = plan.slides.length;
  const slide = plan.slides[index];
  const ds = plan.designSystem;
  const type = TYPE[ds.typography] || TYPE.bold_sans;
  const layout = effectiveLayout(slide, hasPhoto);
  const hasMaster = typeof masterAlpha === 'number';
  const flat = FLAT_LAYOUTS.includes(layout);
  const darkBase = DARK_BASE_LAYOUTS.includes(layout);
  const isHook = slide.role === 'hook';

  // background and the colours that read on it
  let bg;
  if (darkBase) bg = '#000000';
  else if (layout === 'cta_card' || layout === 'photo_split' || (flat && hasMaster)) bg = ds.primaryColor; // with a master picture every frame shares one tint, so the picture stays continuous
  else if (layout === 'poster') bg = index % 2 === 0 ? ds.primaryColor : ds.accentColor;
  else bg = index % 2 === 0 ? ds.primaryColor : ds.secondaryColor;
  const fg = darkBase ? '#FFFFFF' : textOn(bg);
  const accent = layout === 'poster' && bg === ds.accentColor ? textOn(bg) : accentOn(ds.accentColor, darkBase ? '#222222' : bg);

  const parts = [];

  // 1 background (photo layouts get theirs from the photo itself)
  if (layout === 'photo_full' || layout === 'closeup') {
    parts.push(`<defs><linearGradient id="scrim" x1="0" y1="0" x2="0" y2="1"><stop offset="0.3" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.82"/></linearGradient></defs><rect width="${SIZE}" height="${SIZE}" fill="url(#scrim)"/>`);
  } else if (layout === 'photo_split') {
    parts.push(`<defs><clipPath id="panel"><rect x="0" y="${SPLIT_PHOTO_HEIGHT}" width="${SIZE}" height="${SIZE - SPLIT_PHOTO_HEIGHT}"/></clipPath></defs>`);
    parts.push(`<rect x="0" y="${SPLIT_PHOTO_HEIGHT}" width="${SIZE}" height="${SIZE - SPLIT_PHOTO_HEIGHT}" fill="${bg}"/>`);
  } else if (layout === 'before_after') {
    parts.push(`<defs><linearGradient id="top" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity="0.6"/><stop offset="1" stop-color="#000" stop-opacity="0"/></linearGradient><linearGradient id="bottom" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.82"/></linearGradient></defs><rect width="${SIZE}" height="400" fill="url(#top)"/><rect y="540" width="${SIZE}" height="540" fill="url(#bottom)"/>`);
  } else if (hasMaster) {
    // one uniform tint of the primary colour over the master picture's slice: strong enough that the text is readable on any picture
    parts.push(`<rect width="${SIZE}" height="${SIZE}" fill="${ds.primaryColor}" fill-opacity="${masterAlpha}"/>`);
  } else {
    parts.push(backgroundSvg(ds.backgroundStyle, bg, fg, accent));
  }

  // 2 shared graphics, drawn in wide coordinates and shifted so this frame shows its own slice. The master picture, when there is one, replaces them.
  const wideShift = `translate(${-index * SIZE},0)`;
  const graphics = hasMaster ? '' : graphicsLayer(ds.graphicLanguage, n, fg, seedOf(plan));
  if (graphics && !darkBase) parts.push(`<g transform="${wideShift}"${layout === 'photo_split' ? ' clip-path="url(#panel)"' : ''}>${graphics}</g>`);
  const shapes = boundaryShapes(plan, ds.accentColor);
  if (shapes) parts.push(`<g transform="${wideShift}">${shapes}</g>`);

  // 3 words
  const x = layout === 'cta_card' ? SIZE / 2 : MARGIN;
  const anchor = layout === 'cta_card' ? 'middle' : 'start';
  const wide = { top: TEXT_TOP, bottom: TEXT_BOTTOM, width: TEXT_WIDTH };
  const bodyStrong = { ...type.body, weight: 600 };
  let layoutInfo;
  const flag = (info) => ({ headSize: info.head.size, truncated: info.head.truncated || !!(info.body && info.body.truncated) });
  let truncated = false;
  let headSize = 0;
  const noteFit = (fit) => { if (fit.truncated) truncated = true; };

  if (layout === 'photo_full') {
    // a composited product stands above BASE_Y, so the words stay under it
    const placed = !!plan.storyboard?.[index]?.composite; // less height, so the type starts smaller to keep every word
    const region = placed ? { ...wide, top: BASE_Y + 30 } : wide;
    layoutInfo = stackText({ headline: slide.headline, body: slide.body, type, region, headMax: placed ? 52 : isHook ? 104 : 90, headMin: placed ? 34 : 44, bodyMax: placed ? 30 : 42, bodyMin: placed ? 26 : 32, fill: fg, anchor, x, align: 'bottom' });
    parts.push(`<rect x="${MARGIN}" y="${Math.max(TEXT_TOP, Math.round(layoutInfo.startY - 34))}" width="96" height="10" fill="${accent}"/>`);
  } else if (layout === 'closeup') {
    layoutInfo = stackText({ headline: slide.headline, body: slide.body, type, region: wide, headMax: 80, headMin: 40, bodyMax: 40, bodyMin: 32, fill: fg, anchor, x, align: 'bottom' });
    parts.push(`<rect x="${MARGIN}" y="${Math.max(TEXT_TOP, Math.round(layoutInfo.startY - 34))}" width="96" height="10" fill="${accent}"/>`);
    parts.push(`<circle cx="${SIZE - MARGIN - 56}" cy="${TEXT_TOP + 40}" r="56" fill="none" stroke="#FFFFFF" stroke-width="6"/><line x1="${SIZE - MARGIN - 16}" y1="${TEXT_TOP + 80}" x2="${SIZE - MARGIN + 6}" y2="${TEXT_TOP + 102}" stroke="#FFFFFF" stroke-width="9" stroke-linecap="round"/>`);
  } else if (layout === 'photo_split') {
    layoutInfo = stackText({ headline: slide.headline, body: slide.body, type, region: { top: SPLIT_PHOTO_HEIGHT + 50, bottom: TEXT_BOTTOM, width: TEXT_WIDTH }, headMax: 70, headMin: 36, bodyMax: 36, bodyMin: 32, fill: fg, anchor, x, align: 'top' });
    parts.push(`<rect x="${MARGIN}" y="${SPLIT_PHOTO_HEIGHT + 22}" width="96" height="10" fill="${accent}"/>`);
  } else if (layout === 'numbered') {
    const ordinal = plan.slides.slice(0, index + 1).filter((s) => effectiveLayout(s, hasPhoto) === 'numbered').length;
    parts.push(`<text x="${MARGIN - 6}" y="${TEXT_TOP + 210}" font-family="${SANS}" font-size="230" font-weight="900" letter-spacing="-6" fill="${accent}">${String(ordinal).padStart(2, '0')}</text>`);
    layoutInfo = stackText({ headline: slide.headline, body: slide.body, type, region: { top: TEXT_TOP + 270, bottom: TEXT_BOTTOM, width: TEXT_WIDTH }, headMax: 72, headMin: 38, bodyMax: 40, bodyMin: 32, fill: fg, anchor, x, align: 'top' });
  } else if (layout === 'quote') {
    parts.push(`<text x="${MARGIN - 10}" y="${TEXT_TOP + 230}" font-family="${SERIF}" font-size="300" font-weight="700" fill="${accent}">&#8220;</text>`);
    layoutInfo = stackText({ headline: slide.headline, body: slide.body, type, region: { top: TEXT_TOP + 250, bottom: TEXT_BOTTOM, width: TEXT_WIDTH }, headMax: 70, headMin: 38, bodyMax: 36, bodyMin: 32, fill: fg, anchor, x, align: 'top', italic: type === TYPE.editorial_serif });
  } else if (layout === 'cta_card') {
    layoutInfo = stackText({ headline: slide.headline, body: slide.body, type, region: { top: TEXT_TOP + 60, bottom: TEXT_BOTTOM - 60, width: TEXT_WIDTH - 120 }, headMax: 100, headMin: 44, bodyMax: 42, bodyMin: 32, fill: fg, anchor, x, align: 'center' });
    parts.push(`<rect x="${SIZE / 2 - 60}" y="${Math.max(TEXT_TOP, Math.round(layoutInfo.startY - 54))}" width="120" height="10" fill="${accent}"/>`);
  } else if (layout === 'poster') {
    // contrarian: the type IS the picture
    layoutInfo = stackText({ headline: slide.headline, body: slide.body, type, region: { top: TEXT_TOP, bottom: TEXT_BOTTOM, width: TEXT_WIDTH }, headMax: 150, headMin: 56, bodyMax: 38, bodyMin: 32, fill: fg, anchor, x, align: 'center' });
    parts.push(`<rect x="${MARGIN}" y="${TEXT_TOP - 20}" width="140" height="14" fill="${accent}"/>`);
  } else if (layout === 'split_compare') {
    const c = slide.compare;
    const head = stackText({ headline: slide.headline, body: '', type, region: { top: TEXT_TOP, bottom: TEXT_TOP + 230, width: TEXT_WIDTH }, headMax: 64, headMin: 34, bodyMax: 32, bodyMin: 32, fill: fg, anchor, x, align: 'top' });
    parts.push(head.svg);
    const cardTop = 400; const cardH = 340; const gap = 76; const cardW = (TEXT_WIDTH - gap) / 2;
    [['left', MARGIN, fg, 0.09], ['right', MARGIN + cardW + gap, ds.accentColor, 0.24]].forEach(([side, cx, tint, op]) => {
      const label = side === 'left' ? c.leftLabel : c.rightLabel;
      const text = side === 'left' ? c.leftText : c.rightText;
      parts.push(`<rect x="${cx}" y="${cardTop}" width="${cardW}" height="${cardH}" rx="28" fill="${tint}" fill-opacity="${op}"/>`);
      if (label) parts.push(`<text x="${cx + 28}" y="${cardTop + 56}" font-family="${SANS}" font-size="32" font-weight="800" letter-spacing="1" fill="${accent}">${escapeXml(label.toUpperCase())}</text>`);
      const fit = fitText({ text: text, width: cardW - 56, maxHeight: cardH - 110, maxSize: 44, minSize: 32, lineHeight: 1.25, charW: bodyStrong.charW });
      noteFit(fit);
      parts.push(textLines({ lines: fit.lines, x: cx + 28, y: cardTop + 86, size: fit.size, lineHeight: 1.25, font: bodyStrong, fill: fg }));
    });
    parts.push(`<circle cx="${SIZE / 2}" cy="${cardTop + cardH / 2}"  r="34" fill="${ds.accentColor}"/><text x="${SIZE / 2}" y="${cardTop + cardH / 2 + 11}" font-family="${SANS}" font-size="32" font-weight="900" fill="${textOn(ds.accentColor)}" text-anchor="middle">VS</text>`);
    if (slide.body) {
      const v = fitText({ text: slide.body, width: TEXT_WIDTH, maxHeight: TEXT_BOTTOM - (cardTop + cardH + 36), maxSize: 38, minSize: 32, lineHeight: 1.3, charW: bodyStrong.charW });
      noteFit(v);
      parts.push(textLines({ lines: v.lines, x: MARGIN, y: cardTop + cardH + 36, size: v.size, lineHeight: 1.3, font: bodyStrong, fill: fg }));
    }
    layoutInfo = head;
  } else if (layout === 'before_after') {
    const c = slide.compare;
    // with real pictures the words move below the product (upper middle of the 'after' picture); the drawn version keeps its layout
    const pictured = !!plan.storyboard?.[index]?.needsImage;
    const at = pictured ? { line: 0, knob: 360, pill: 56, head: [630, 765], text: 785 } : { line: 440, knob: 540, pill: 130, head: [214, 420], text: 640 };
    parts.push(`<rect x="${SIZE / 2 - 3}" y="${at.line}" width="6" height="${(pictured ? 610 : SIZE) - at.line}" fill="#FFFFFF"/><circle cx="${SIZE / 2}" cy="${at.knob}" r="46" fill="#FFFFFF"/><polygon points="${SIZE / 2 - 26},${at.knob} ${SIZE / 2 - 10},${at.knob - 13} ${SIZE / 2 - 10},${at.knob + 13}" fill="#111111"/><polygon points="${SIZE / 2 + 26},${at.knob} ${SIZE / 2 + 10},${at.knob - 13} ${SIZE / 2 + 10},${at.knob + 13}" fill="#111111"/>`);
    parts.push(pill({ x: MARGIN, y: at.pill, text: c.leftLabel }) + pill({ x: SIZE - MARGIN, y: at.pill, text: c.rightLabel, right: true }));
    const head = stackText({ headline: slide.headline, body: '', type, region: { top: at.head[0], bottom: at.head[1], width: TEXT_WIDTH }, headMax: pictured ? 52 : 68, headMin: pictured ? 32 : 36, bodyMax: 32, bodyMin: 32, fill: '#FFFFFF', anchor, x, align: 'top' });
    parts.push(head.svg);
    const colW = 430;
    [[c.leftText, MARGIN], [c.rightText, SIZE / 2 + 36]].forEach(([text, cx]) => {
      const fit = fitText({ text, width: colW, maxHeight: TEXT_BOTTOM - at.text, maxSize: pictured ? 32 : 38, minSize: pictured ? 28 : 32, lineHeight: 1.28, charW: bodyStrong.charW });
      noteFit(fit);
      parts.push(textLines({ lines: fit.lines, x: cx, y: at.text, size: fit.size, lineHeight: 1.28, font: bodyStrong, fill: '#FFFFFF' }));
    });
    layoutInfo = head;
  } else if (layout === 'big_stat') {
    const st = slide.stat;
    const hasBars = st.bars && st.bars.length >= 2;
    const kick = stackText({ headline: slide.headline, body: '', type, region: { top: TEXT_TOP, bottom: TEXT_TOP + 170, width: TEXT_WIDTH }, headMax: 56, headMin: 32, bodyMax: 32, bodyMin: 32, fill: fg, anchor, x, align: 'top' });
    parts.push(kick.svg);
    const valueMax = hasBars ? 190 : 250;
    const valueSize = Math.max(90, Math.min(valueMax, Math.floor(TEXT_WIDTH / (Math.max(1, st.value.length) * 0.72))));
    const valueY = TEXT_TOP + (hasBars ? 190 : 250);
    parts.push(`<text x="${MARGIN - 6}" y="${valueY + valueSize * 0.8}" font-family="${SANS}" font-size="${valueSize}" font-weight="900" letter-spacing="-4" fill="${accent}">${escapeXml(st.value)}</text>`);
    const labelTop = valueY + valueSize * 0.95 + 20;
    const label = fitText({ text: st.label, width: TEXT_WIDTH, maxHeight: hasBars ? 100 : 150, maxSize: 42, minSize: 32, lineHeight: 1.25, charW: bodyStrong.charW });
    noteFit(label);
    parts.push(textLines({ lines: label.lines, x: MARGIN, y: labelTop, size: label.size, lineHeight: 1.25, font: bodyStrong, fill: fg }));
    if (hasBars) {
      const max = Math.max(...st.bars.map((b) => b.value)) || 1;
      st.bars.forEach((b, k) => {
        const y0 = 600 + k * 58;
        const w = Math.max(14, Math.round((TEXT_WIDTH - 140) * (b.value / max)));
        parts.push(`<text x="${MARGIN}" y="${y0 + 20}" font-family="${SANS}" font-size="32" font-weight="600" fill="${fg}" fill-opacity="0.85">${escapeXml(b.label)}</text>`);
        parts.push(`<rect x="${MARGIN}" y="${y0 + 28}" width="${w}" height="18" rx="9" fill="${k === 0 ? accent : fg}" fill-opacity="${k === 0 ? 1 : 0.45}"/><text x="${MARGIN + w + 14}" y="${y0 + 45}" font-family="${SANS}" font-size="32" font-weight="800" fill="${fg}">${escapeXml(String(b.value))}</text>`);
      });
    }
    if (slide.body) {
      // the note sits below whatever came before it, never on top of it
      const barsEnd = hasBars ? 600 + st.bars.length * 58 + 4 : 0;
      const above = hasBars ? barsEnd : labelTop + label.height + 24;
      const top = Math.max(above, hasBars ? barsEnd : TEXT_BOTTOM - 150) + 24;
      if (TEXT_BOTTOM - top >= 44) {
        const note = fitText({ text: slide.body, width: TEXT_WIDTH, maxHeight: TEXT_BOTTOM - top, maxSize: 32, minSize: 32, lineHeight: 1.3, charW: type.body.charW });
        noteFit(note);
        parts.push(`<rect x="${MARGIN}" y="${top - 18}" width="72" height="6" fill="${accent}"/>` + textLines({ lines: note.lines, x: MARGIN, y: top, size: note.size, lineHeight: 1.3, font: type.body, fill: fg }));
      } else {
        truncated = true; // no room left for the note
      }
    }
    layoutInfo = kick;
  } else if (layout === 'checklist') {
    const items = slide.items;
    const variant = (ARCHETYPES[plan.archetype] && ARCHETYPES[plan.archetype].checklistVariant) || 'diagram';
    const head = stackText({ headline: slide.headline, body: '', type, region: { top: TEXT_TOP, bottom: TEXT_TOP + 190, width: TEXT_WIDTH }, headMax: 64, headMin: 34, bodyMax: 32, bodyMin: 32, fill: fg, anchor, x, align: 'top' });
    parts.push(head.svg);
    const listTop = TEXT_TOP + 240;
    const listBottom = slide.body ? TEXT_BOTTOM - 130 : TEXT_BOTTOM;
    const rowH = Math.min(150, Math.floor((listBottom - listTop) / items.length));
    if (variant === 'diagram') {
      const cx = MARGIN + 36;
      parts.push(`<line x1="${cx}" y1="${listTop + rowH / 2}" x2="${cx}" y2="${listTop + rowH * (items.length - 1) + rowH / 2}" stroke="${accent}" stroke-opacity="0.5" stroke-width="5"/>`);
    }
    items.forEach((item, k) => {
      const y0 = listTop + k * rowH;
      const textX = variant === 'diagram' ? MARGIN + 100 : MARGIN + 120;
      if (variant === 'diagram') {
        parts.push(`<circle cx="${MARGIN + 36}" cy="${y0 + rowH / 2}" r="34" fill="${accent}"/><text x="${MARGIN + 36}" y="${y0 + rowH / 2 + 13}" font-family="${SANS}" font-size="36" font-weight="900" fill="${textOn(accent)}" text-anchor="middle">${k + 1}</text>`);
      } else {
        parts.push(`<text x="${MARGIN}" y="${y0 + rowH / 2 + 30}" font-family="${SANS}" font-size="90" font-weight="900" letter-spacing="-3" fill="${accent}">${k + 1}</text>`);
        if (k < items.length - 1) parts.push(`<line x1="${MARGIN}" y1="${y0 + rowH - 4}" x2="${SIZE - MARGIN}" y2="${y0 + rowH - 4}" stroke="${fg}" stroke-opacity="0.2" stroke-width="2"/>`);
      }
      const fit = fitText({ text: item, width: SIZE - MARGIN - textX, maxHeight: rowH - 20, maxSize: 42, minSize: 32, lineHeight: 1.2, charW: bodyStrong.charW });
      noteFit(fit);
      parts.push(textLines({ lines: fit.lines, x: textX, y: y0 + (rowH - fit.height) / 2, size: fit.size, lineHeight: 1.2, font: bodyStrong, fill: fg }));
    });
    if (slide.body) {
      const foot = fitText({ text: slide.body, width: TEXT_WIDTH, maxHeight: 125, maxSize: 34, minSize: 32, lineHeight: 1.25, charW: type.body.charW });
      noteFit(foot);
      parts.push(textLines({ lines: foot.lines, x: MARGIN, y: TEXT_BOTTOM - 125, size: foot.size, lineHeight: 1.25, font: type.body, fill: fg }));
    }
    layoutInfo = head;
  } else {
    parts.push(`<rect x="${MARGIN}" y="${TEXT_TOP}" width="96" height="10" fill="${accent}"/>`);
    layoutInfo = stackText({ headline: slide.headline, body: slide.body, type, region: { top: TEXT_TOP + 40, bottom: TEXT_BOTTOM, width: TEXT_WIDTH }, headMax: isHook ? 104 : 92, headMin: 44, bodyMax: 44, bodyMin: 32, fill: fg, anchor, x, align: 'center' });
  }
  if (layoutInfo.svg && !['split_compare', 'before_after', 'big_stat', 'checklist'].includes(layout)) parts.push(layoutInfo.svg);
  const info = flag(layoutInfo);
  headSize = info.headSize; truncated = truncated || info.truncated;

  // 4 hand-off to the next frame, and where we are in the story
  if (slide.transition === 'swipe_cue' && index < n - 1) {
    const cx = SIZE - MARGIN - 70; const cy = SIZE - 96;
    parts.push([0, 1, 2].map((k) => `<path d="M ${cx + k * 26} ${cy} l 16 16 l -16 16" fill="none" stroke="${darkBase ? '#FFFFFF' : accent}" stroke-opacity="${1 - k * 0.3}" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>`).join(''));
  }
  const barW = SIZE - 2 * MARGIN;
  const track = darkBase ? '#FFFFFF' : fg;
  parts.push(`<rect x="${MARGIN}" y="${SIZE - 44}" width="${barW}" height="6" rx="3" fill="${track}" fill-opacity="0.25"/><rect x="${MARGIN}" y="${SIZE - 44}" width="${Math.round(barW * (index + 1) / n)}" height="6" rx="3" fill="${darkBase ? '#FFFFFF' : accent}"/>`);

  const svg = `<svg width="${SIZE}" height="${SIZE}" viewBox="0 0 ${SIZE} ${SIZE}" xmlns="http://www.w3.org/2000/svg">${parts.join('')}</svg>`;
  const base = layout === 'before_after' ? 'before_after' : layout === 'closeup' ? 'closeup' : layout === 'photo_full' ? 'photo_full' : layout === 'photo_split' ? 'photo_split' : hasMaster ? 'master' : 'flat';
  return { svg, layout, isPhoto: PHOTO_LAYOUTS.includes(layout), base, bg, text: { headSize, truncated } };
};

// ------------------------------------------------------------------ pixels

const treat = (pipeline, treatment, primary) => {
  switch (treatment) {
    case 'mono': return pipeline.grayscale();
    case 'brand_duotone': return pipeline.grayscale().tint(primary);
    case 'warm_grade': return pipeline.modulate({ saturation: 1.12, brightness: 1.02 }).recomb([[1.06, 0, 0], [0, 1, 0], [0, 0, 0.88]]);
    case 'high_contrast': return pipeline.linear(1.25, -32).modulate({ saturation: 1.1 });
    default: return pipeline;
  }
};

// One wide photo, treated once, that every photo frame crops from at a different offset.
const preparePan = async (photoBuffer, plan, height) => {
  const n = plan.slides.length;
  const panW = SIZE + (n - 1) * PAN_STEP;
  const pipeline = sharp(photoBuffer).rotate().resize(panW, height, { fit: 'cover', position: 'centre' });
  return treat(pipeline, plan.designSystem.imageTreatment, plan.designSystem.primaryColor).png().toBuffer();
};

// `slideImages[i]`: a photograph made for that frame alone. It is never panned, zoomed or colour-treated (that would alter the product).
// Puts a generated picture into its frame without cutting the product off. Only a negligible difference in shape is trimmed; anything more and the WHOLE
// picture is shown, over a blurred enlargement of itself.
const MAX_TRIM = 0.02;
const fitPicture = async (buffer, width, height) => {
  const upright = await sharp(buffer).rotate().png().toBuffer();
  const meta = await sharp(upright).metadata();
  const have = meta.width / meta.height;
  const want = width / height;
  if (1 - Math.min(have, want) / Math.max(have, want) <= MAX_TRIM) return sharp(upright).resize(width, height, { fit: 'cover', position: 'centre' }).png().toBuffer();
  const backdrop = await sharp(upright).resize(width, height, { fit: 'cover' }).blur(30).png().toBuffer();
  const whole = await sharp(upright).resize(width, height, { fit: 'inside' }).png().toBuffer();
  return sharp(backdrop).composite([{ input: whole, gravity: 'centre' }]).png().toBuffer();
};

const renderCarousel = async ({ plan, photoBuffer, masterSlices, scrimAlpha, slideImages = [], overlays = [] }) => {
  const hasPhoto = !!photoBuffer;
  const n = plan.slides.length;
  const masterReady = Array.isArray(masterSlices) && masterSlices.length >= n && typeof scrimAlpha === 'number';
  const layoutsOf = plan.slides.map((s) => (!hasPhoto && PHOTO_LAYOUTS.includes(s.layout) ? 'statement' : s.layout));
  const panFull = hasPhoto && layoutsOf.some((l) => l === 'photo_full' || l === 'before_after') ? await preparePan(photoBuffer, plan, SIZE) : null;
  const panSplit = hasPhoto && layoutsOf.includes('photo_split') ? await preparePan(photoBuffer, plan, SPLIT_PHOTO_HEIGHT) : null;
  const ds = plan.designSystem;

  const solid = (w, h, color) => sharp({ create: { width: w, height: h, channels: 3, background: color } });
  let closeupCount = 0;
  const frames = [];
  for (let i = 0; i < n; i += 1) {
    const built = buildSlideSvg({ plan, index: i, hasPhoto, masterAlpha: masterReady ? scrimAlpha : undefined });
    const left = i * PAN_STEP;
    let base;
    const own = slideImages[i];
    if (own && built.base === 'before_after') {
      // two pictures, neither recoloured: the muted 'before' of the drawn version would alter the product
      const half = SIZE / 2;
      const before = await sharp(own.before).rotate().resize(half, SIZE, { fit: 'cover', position: 'centre' }).png().toBuffer();
      const after = await fitPicture(own.after, half, SIZE);
      base = solid(SIZE, SIZE, '#000000').composite([{ input: before, left: 0, top: 0 }, { input: after, left: half, top: 0 }]);
    } else if (own && (built.base === 'photo_full' || built.base === 'closeup')) {
      base = sharp(await fitPicture(own, SIZE, SIZE));
    } else if (own && built.base === 'photo_split') {
      const crop = await fitPicture(own, SIZE, SPLIT_PHOTO_HEIGHT);
      base = solid(SIZE, SIZE, built.bg).composite([{ input: crop, top: 0, left: 0 }]);
    } else if (built.base === 'photo_full') {
      base = sharp(panFull).extract({ left, top: 0, width: SIZE, height: SIZE });
    } else if (built.base === 'photo_split') {
      const crop = await sharp(panSplit).extract({ left, top: 0, width: SIZE, height: SPLIT_PHOTO_HEIGHT }).png().toBuffer();
      base = solid(SIZE, SIZE, built.bg).composite([{ input: crop, top: 0, left: 0 }]);
    } else if (built.base === 'closeup') {
      // a tight crop of the product photo, a different part of it each time
      const [fx, fy] = CLOSEUP_FOCUS[closeupCount % CLOSEUP_FOCUS.length];
      closeupCount += 1;
      const Z = Math.round(SIZE * CLOSEUP_ZOOM);
      const zoomed = sharp(photoBuffer).rotate().resize(Z, Z, { fit: 'cover', position: 'centre' });
      const treated = await treat(zoomed, ds.imageTreatment, ds.primaryColor).png().toBuffer();
      base = sharp(treated).extract({ left: Math.floor((Z - SIZE) * fx), top: Math.floor((Z - SIZE) * fy), width: SIZE, height: SIZE });
    } else if (built.base === 'before_after') {
      // the same picture twice: muted for "before", vivid for "after". Without a photo, two flat colours say the same thing.
      const half = SIZE / 2;
      if (hasPhoto) {
        const crop = await sharp(panFull).extract({ left, top: 0, width: SIZE, height: SIZE }).png().toBuffer();
        const before = await sharp(crop).extract({ left: 0, top: 0, width: half, height: SIZE }).grayscale().modulate({ brightness: 0.82 }).png().toBuffer();
        const after = await sharp(crop).extract({ left: half, top: 0, width: half, height: SIZE }).modulate({ saturation: 1.3, brightness: 1.04 }).png().toBuffer();
        base = solid(SIZE, SIZE, '#000000').composite([{ input: before, left: 0, top: 0 }, { input: after, left: half, top: 0 }]);
      } else {
        const after = await solid(half, SIZE, mix(ds.accentColor, ds.primaryColor, 0.3)).png().toBuffer();
        base = solid(SIZE, SIZE, mix(ds.primaryColor, '#808080', 0.55)).composite([{ input: after, left: half, top: 0 }]);
      }
    } else if (built.base === 'master') {
      base = sharp(masterSlices[i]);
    } else {
      base = solid(SIZE, SIZE, built.bg);
    }
    const buffer = await base.png().toBuffer().then((b) => sharp(b).composite([{ input: Buffer.from(built.svg), top: 0, left: 0 }, ...(overlays[i] || [])]).png().toBuffer()); // overlays sit above the darkening, so they keep their colours
    frames.push({ buffer, layout: built.layout, requestedLayout: plan.slides[i].layout, base: built.base, truncated: built.text.truncated });
  }
  return frames;
};

module.exports = { SIZE, PAN_STEP, buildSlideSvg, renderCarousel, fitText, wrap, escapeXml, mix, treat, TYPE, stackText, SANS, SERIF };
