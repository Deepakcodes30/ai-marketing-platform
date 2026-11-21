const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

// Slides and video frames are drawn from SVG text by the system's font library
// (fontconfig). On a server with no fonts installed every letter turns into the
// same empty box. This points fontconfig at the fonts shipped in
// backend/assets/fonts as well as whatever the machine already has, so text
// looks the same everywhere. Call it before the first picture with text is
// drawn: the app entry points and the carousel renderer do.
//
// Set BUNDLED_FONTS=off to skip it (the machine's own fonts are then used).

const FONT_DIR = path.join(__dirname, '..', '..', 'assets', 'fonts');
const GENERATED_PREFIX = 'aimarket-fonts-';

const SYSTEM_CONFIGS = ['/etc/fonts/fonts.conf', '/opt/homebrew/etc/fonts/fonts.conf', '/usr/local/etc/fonts/fonts.conf'];

const escapeXml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

let result = null;

const ensureBundledFonts = () => {
  if (result) return result;
  result = { enabled: false, dir: FONT_DIR, config: null, reason: '' };

  if (String(process.env.BUNDLED_FONTS || '').toLowerCase() === 'off') { result.reason = 'turned off by BUNDLED_FONTS=off'; return result; }
  if (!fs.existsSync(FONT_DIR) || !fs.readdirSync(FONT_DIR).some((f) => /\.(ttf|otf)$/i.test(f))) { result.reason = 'no font files in assets/fonts'; return result; }

  // Keep whatever fontconfig setup was already chosen (for example by the host); ours only adds to it.
  const current = process.env.FONTCONFIG_FILE;
  if (current && path.basename(current).startsWith(GENERATED_PREFIX)) { result.enabled = true; result.config = current; return result; }
  const base = [current, ...SYSTEM_CONFIGS].find((p) => p && fs.existsSync(p));

  const xml = `<?xml version="1.0"?>
<!DOCTYPE fontconfig SYSTEM "urn:fontconfig:fonts.dtd">
<fontconfig>
${base ? `  <include ignore_missing="yes">${escapeXml(base)}</include>\n` : ''}  <dir>${escapeXml(FONT_DIR)}</dir>
  <cachedir>${escapeXml(path.join(os.tmpdir(), 'aimarket-fontcache'))}</cachedir>
</fontconfig>
`;
  const name = `${GENERATED_PREFIX}${crypto.createHash('sha1').update(xml).digest('hex').slice(0, 12)}.conf`;
  const file = path.join(os.tmpdir(), name);
  try {
    if (!fs.existsSync(file)) fs.writeFileSync(file, xml, { mode: 0o644 });
    process.env.FONTCONFIG_FILE = file;
    result.enabled = true;
    result.config = file;
  } catch (err) {
    result.reason = `could not write the font configuration (${err.message})`;
  }
  return result;
};

module.exports = { ensureBundledFonts, FONT_DIR };
