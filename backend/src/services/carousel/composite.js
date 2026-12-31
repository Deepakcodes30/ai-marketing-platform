// Places the REAL product artwork (a transparent PNG) into a generated scene, so its logo, text, shape and colours come from the file, not from a model.
// It is resized to fit, never redrawn or recoloured. No perspective correction and no relighting of the product: only a shadow under it.
const sharp = require('sharp');

const SIZE = 1080;
const BASE_Y = Math.round(SIZE * 0.52); // where the product stands; the headline lives below this
// a split slide's picture area is only the top 560px, so the product stands lower within it
const SPLIT_HEIGHT = 560;
const SPLIT_BASE_Y = 510;
const SPOTS = { hero: { height: 0.4, x: 0.5 }, natural_scene: { height: 0.32, x: 0.34 }, supporting: { height: 0.22, x: 0.76 } };
const MAX_WIDTH = 0.6;

// -> the artwork trimmed to its visible part, or null when the picture is not a usable cut-out (opaque background, nothing visible)
const getCutout = async (buffer) => {
  try {
    const { data, info } = await sharp(buffer).rotate().ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    let clear = 0; let minX = info.width; let minY = info.height; let maxX = -1; let maxY = -1;
    for (let y = 0; y < info.height; y += 1) {
      for (let x = 0; x < info.width; x += 1) {
        const a = data[(y * info.width + x) * 4 + 3];
        if (a < 10) { clear += 1; continue; }
        if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y;
      }
    }
    const width = maxX - minX + 1; const height = maxY - minY + 1;
    if (clear / (info.width * info.height) < 0.05 || width < 16 || height < 16) return null;
    const trimmed = await sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } }).extract({ left: minX, top: minY, width, height }).png().toBuffer();
    return { buffer: trimmed, width, height };
  } catch (err) {
    return null;
  }
};

// -> sharp composite layers (shadow, then product) for a finished 1080x1080 frame
const productLayers = async (cutout, placement, baseY = BASE_Y) => {
  const spot = SPOTS[placement];
  const scale = Math.min((spot.height * SIZE) / cutout.height, (MAX_WIDTH * SIZE) / cutout.width);
  const width = Math.round(cutout.width * scale); const height = Math.round(cutout.height * scale);
  const left = Math.max(0, Math.min(SIZE - width, Math.round(spot.x * SIZE - width / 2)));
  const top = baseY - height;
  const cx = left + width / 2;
  const shadow = `<svg width="${SIZE}" height="${SIZE}" xmlns="http://www.w3.org/2000/svg"><defs><filter id="a" x="-1" y="-3" width="3" height="7"><feGaussianBlur stdDeviation="${Math.max(3, width * 0.07)}"/></filter><filter id="b" x="-1" y="-3" width="3" height="7"><feGaussianBlur stdDeviation="3"/></filter></defs><ellipse cx="${cx}" cy="${baseY}" rx="${width * 0.65}" ry="${width * 0.11}" fill="#000" fill-opacity="0.35" filter="url(#a)"/><ellipse cx="${cx}" cy="${baseY - 2}" rx="${width * 0.44}" ry="${Math.max(3, width * 0.035)}" fill="#000" fill-opacity="0.55" filter="url(#b)"/></svg>`;
  const product = await sharp(cutout.buffer).resize(width, height, { fit: 'fill', kernel: 'lanczos3' }).png().toBuffer();
  return [{ input: Buffer.from(shadow), left: 0, top: 0 }, { input: product, left, top }];
};

const canComposite = (shot) => !!shot && shot.needsImage && !shot.person && !!SPOTS[shot.placement];

module.exports = { SIZE, BASE_Y, SPLIT_BASE_Y, SPLIT_HEIGHT, SPOTS, getCutout, productLayers, canComposite };
