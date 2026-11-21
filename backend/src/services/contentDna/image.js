// The dominant colour family of a post's picture. Reading the picture can fail for ordinary reasons (a private or removed file, an odd format); then there is simply
// no colour tag - never a guess.
const sharp = require('sharp');
const { fetchPublicImage } = require('../../utils/httpFetch.util');

// Pure: 8-bit RGB triples -> a family name.
const familyOf = (pixels) => {
  if (!pixels.length) return null;
  let l = 0; let sat = 0; let x = 0; let y = 0; let w = 0;
  for (const [r, g, b] of pixels) {
    const mx = Math.max(r, g, b) / 255; const mn = Math.min(r, g, b) / 255; const d = mx - mn;
    const light = (mx + mn) / 2;
    const s = d === 0 ? 0 : d / (1 - Math.abs(2 * light - 1) || 1);
    let h = 0;
    if (d !== 0) {
      if (mx === r / 255) h = ((g - b) / 255 / d) % 6; else if (mx === g / 255) h = (b - r) / 255 / d + 2; else h = (r - g) / 255 / d + 4;
      h *= 60; if (h < 0) h += 360;
    }
    l += light; sat += s;
    const weight = s * (1 - Math.abs(2 * light - 1)); // vivid, mid-tone pixels decide the hue; near-white, near-black and grey ones barely count
    x += Math.cos((h * Math.PI) / 180) * weight; y += Math.sin((h * Math.PI) / 180) * weight; w += weight;
  }
  const n = pixels.length; const light = l / n; const s = sat / n;
  if (light < 0.2) return 'dark';
  if (s < 0.14 || w / n < 0.04) return light > 0.75 ? 'light_neutral' : 'muted_neutral';
  let hue = (Math.atan2(y, x) * 180) / Math.PI; if (hue < 0) hue += 360;
  if (hue < 65 || hue >= 335) return 'warm_tones';
  if (hue < 165) return 'green_tones';
  if (hue < 265) return 'blue_tones';
  return 'pink_purple_tones';
};

const colorFamilyOfBuffer = async (buffer) => {
  try {
    const { data, info } = await sharp(buffer).resize(24, 24, { fit: 'inside' }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const px = [];
    for (let i = 0; i + 2 < data.length; i += info.channels) px.push([data[i], data[i + 1], data[i + 2]]);
    return familyOf(px);
  } catch (err) {
    return null;
  }
};

const colorFamilyOfUrl = async (url) => {
  if (!url || typeof url !== 'string') return null;
  try {
    const bytes = await fetchPublicImage(url, { maxBytes: 8 * 1024 * 1024, timeoutMs: 10000 }); // guarded: the address comes from outside
    return bytes ? await colorFamilyOfBuffer(bytes) : null;
  } catch (err) {
    return null;
  }
};

module.exports = { familyOf, colorFamilyOfBuffer, colorFamilyOfUrl };
