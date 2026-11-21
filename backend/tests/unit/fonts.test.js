require('../helpers/env');
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const BACKEND = path.join(__dirname, '..', '..');
const FONT_DIR = path.join(BACKEND, 'assets', 'fonts');

// A machine with NO fonts at all: fontconfig pointed at an empty configuration. Each check runs in a fresh process because fontconfig
// reads its configuration once, the first time text is drawn.
let emptyConf;
before(() => {
  emptyConf = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'nofonts-')), 'fonts.conf');
  fs.writeFileSync(emptyConf, '<?xml version="1.0"?><!DOCTYPE fontconfig SYSTEM "urn:fontconfig:fonts.dtd"><fontconfig><cachedir>' + path.dirname(emptyConf) + '</cachedir></fontconfig>');
});
after(() => fs.rmSync(path.dirname(emptyConf), { recursive: true, force: true }));

// A child must not inherit the parent test runner's context, or a nested `node --test` stays silent.
const childEnv = (extra) => { const e = { ...process.env, FONTCONFIG_FILE: emptyConf, ...extra }; delete e.NODE_TEST_CONTEXT; return e; };

const runInFreshProcess = (script, env = {}) => {
  const r = spawnSync(process.execPath, ['-e', script], { cwd: BACKEND, encoding: 'utf8', timeout: 60000, env: childEnv(env) });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim();
};

// Draws two different words and says whether they came out different (they only do if real letters were drawn).
const probe = (a, b, family) => `
  const sharp = require('sharp');
  const draw = (w) => sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="500" height="140"><rect width="500" height="140" fill="#fff"/><text x="10" y="100" font-family="${family}" font-size="80" font-weight="800">' + w + '</text></svg>')).raw().toBuffer();
  Promise.all([draw('${a}'), draw('${b}')]).then(([x, y]) => console.log(x.equals(y) ? 'SAME' : 'DIFFERENT'));
`;
const withFonts = (code) => `require('./src/utils/fonts.util').ensureBundledFonts();${code}`;

describe('the bundled fonts', () => {
  test('are all present, each with a licence', () => {
    const files = fs.readdirSync(FONT_DIR);
    for (const f of ['Inter_400Regular.ttf', 'Inter_500Medium.ttf', 'Inter_600SemiBold.ttf', 'Inter_700Bold.ttf', 'Inter_800ExtraBold.ttf', 'Inter_900Black.ttf', 'NotoSerif_400Regular.ttf', 'NotoSerif_700Bold.ttf', 'NotoSansDevanagari-Regular.ttf', 'NotoSansDevanagari-Bold.ttf', 'OFL-Inter.txt', 'OFL-NotoSerif.txt', 'OFL-NotoSansDevanagari.txt']) {
      assert.ok(files.includes(f), `${f} is missing`);
    }
    for (const f of files.filter((x) => x.endsWith('.ttf'))) assert.ok(fs.statSync(path.join(FONT_DIR, f)).size > 50 * 1024, `${f} looks empty`);
  });

  test('the weights the slide styles use are all there (400, 500, 600, 800, 900 sans; 700 serif)', () => {
    const src = fs.readFileSync(path.join(BACKEND, 'src', 'services', 'carousel', 'render.js'), 'utf8');
    const sansWeights = new Set([...src.matchAll(/family: SANS, weight: (\d+)/g)].map((m) => Number(m[1])));
    const have = new Set(fs.readdirSync(FONT_DIR).map((f) => (f.match(/^Inter_(\d+)/) || [])[1]).filter(Boolean).map(Number));
    for (const w of sansWeights) assert.ok(have.has(w), `no Inter ${w}`);
  });
});

describe('on a machine with no fonts installed', () => {
  test('control: without the bundled fonts, different words draw identically (empty boxes)', () => {
    assert.equal(runInFreshProcess(probe('iiii', 'WWWW', 'Inter, Arial, sans-serif'), { BUNDLED_FONTS: 'off' }), 'SAME');
  });

  test('with the bundled fonts, text is drawn (different words look different)', () => {
    assert.equal(runInFreshProcess(withFonts(probe('iiii', 'WWWW', 'Inter, Arial, sans-serif'))), 'DIFFERENT');
  });

  test('the serif heading font is drawn', () => {
    assert.equal(runInFreshProcess(withFonts(probe('iiii', 'WWWW', 'Georgia, &apos;Noto Serif&apos;, serif'))), 'DIFFERENT');
  });

  test('Hindi / Marathi (Devanagari) text is drawn, not boxes', () => {
    assert.equal(runInFreshProcess(withFonts(probe('नमस्ते', 'धन्यवाद', 'Inter, sans-serif'))), 'DIFFERENT');
  });

  test('turning it off with BUNDLED_FONTS=off leaves the machine\'s own setup alone', () => {
    const r = runInFreshProcess(`const r = require('./src/utils/fonts.util').ensureBundledFonts(); console.log(JSON.stringify({ enabled: r.enabled, file: process.env.FONTCONFIG_FILE }));`, { BUNDLED_FONTS: 'off' });
    const o = JSON.parse(r);
    assert.equal(o.enabled, false);
    assert.equal(o.file, emptyConf);
  });

  test('calling it twice is harmless and keeps the same configuration', () => {
    const o = JSON.parse(runInFreshProcess(`const f = require('./src/utils/fonts.util'); const a = f.ensureBundledFonts(); const c1 = process.env.FONTCONFIG_FILE; f.ensureBundledFonts(); console.log(JSON.stringify({ on: a.enabled, same: c1 === process.env.FONTCONFIG_FILE, ext: require('path').basename(c1) }));`));
    assert.equal(o.on, true);
    assert.equal(o.same, true);
    assert.match(o.ext, /^aimarket-fonts-[0-9a-f]+\.conf$/);
  });

  test('the generated configuration adds the bundled folder on top of the existing one', () => {
    const conf = runInFreshProcess(`require('./src/utils/fonts.util').ensureBundledFonts(); console.log(require('fs').readFileSync(process.env.FONTCONFIG_FILE, 'utf8'));`);
    assert.ok(conf.includes(`<dir>${FONT_DIR}</dir>`));
    assert.ok(conf.includes(emptyConf), 'keeps including the configuration it replaced');
  });

  test('the real carousel renderer draws all ten archetypes differently with no system fonts (the test that failed in the audit)', () => {
    const r = spawnSync(process.execPath, ['--test', '--test-name-pattern=draw text at all|visibly different carousels', 'tests/unit/carousel-archetypes.test.js'], { cwd: BACKEND, encoding: 'utf8', timeout: 120000, env: childEnv({}) });
    assert.match(r.stdout, /# fail 0/, r.stdout.slice(-1500));
    assert.match(r.stdout, /# pass 2/);
  });
});
