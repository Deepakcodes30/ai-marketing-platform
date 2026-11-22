import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, relative } from 'node:path';

const SRC = join(import.meta.dirname, '..', 'src');
const walk = (d) => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
const files = walk(SRC).filter((f) => f.endsWith('.js'));

// Regression checks added in Step 30 (the final regression pass of the UX consolidation).
describe('every component a page draws is imported or defined', () => {
  // Found by the lint pass: Creative Studio used <TextField> without importing it, so ticking "Plan the picture first" crashed the page.
  test('no JSX tag is used without an import or a definition', () => {
    const bad = [];
    for (const f of files) {
      const s = readFileSync(f, 'utf8');
      const tags = new Set([...s.matchAll(/<([A-Z][A-Za-z0-9]*)[\s/>.]/g)].map((m) => m[1]));
      for (const t of tags) {
        const defined = new RegExp(`import\\s+(?:${t}\\b|[^;]*[{,\\s]${t}\\s*[,}]|[^;]*\\bas\\s+${t}\\b)|(?:function|const|let|class|var)\\s+${t}\\b|import\\s*\\*\\s*as\\s+${t}\\b`).test(s);
        if (!defined && !(t === 'Component' && f.endsWith('_app.js'))) bad.push(`${relative(SRC, f)}: <${t}>`);
      }
    }
    assert.deepEqual(bad, []);
  });
  test('the Creative Studio brief fields are imported', () => { assert.match(readFileSync(join(SRC, 'components/content/library/ImagesPanel.js'), 'utf8'), /import TextField from/); });
});

describe('the screens still talk to endpoints the server really has', () => {
  // The backend sits next to the frontend folder (<project>/backend); the older be/backend layout is still found if someone uses it.
  const BE = [
    join(import.meta.dirname, '..', '..', 'backend', 'src', 'routes'),
    join(import.meta.dirname, '..', '..', '..', 'be', 'backend', 'src', 'routes'),
  ].find((d) => existsSync(d)) || '';
  const have = !!BE;
  test('every API root used by the frontend clients is registered on the backend (skipped when the backend folder is not next to this one)', { skip: !have }, () => {
    const routes = readdirSync(BE).map((f) => readFileSync(join(BE, f), 'utf8')).join('\n');
    const missing = new Set();
    for (const f of walk(join(SRC, 'store/api')).filter((x) => x.endsWith('.js'))) {
      for (const m of readFileSync(f, 'utf8').matchAll(/[`'"](\/[a-zA-Z0-9\-_/${}.?=&]+)/g)) {
        const u = m[1].replace(/^\/organizations\/\$\{[^}]+\}\/?/, ''); const first = u.replace(/^\//, '').split(/[/?$]/)[0];
        if (first && !first.startsWith('{') && first !== 'organizations' && !new RegExp(`['"/]${first.replace(/[-]/g, '\\-')}\\b`).test(routes)) missing.add(`${relative(SRC, f)}: ${first}`);
      }
    }
    assert.deepEqual([...missing], []);
  });
});

describe('the Business Brain page only shows what the AI knows', () => {
  // The question cards and "ask" box were removed: nothing else read their answers, so every one cost credits for nothing.
  test('no question cards, ask box or answer calls remain on the page or in its API client', () => {
    const page = readFileSync(join(SRC, 'components/settings/panels/BusinessBrainPanel.js'), 'utf8');
    const api = readFileSync(join(SRC, 'store/api/businessBrainApi.js'), 'utf8');
    for (const bad of [/Ask something else/, /Generate answer/, /useAskBusinessBrain/, /useGenerateStandardAnswer/, /useGetBusinessBrainAnswers/]) {
      assert.doesNotMatch(page, bad);
      assert.doesNotMatch(api, bad);
    }
    assert.doesNotMatch(api, /business-brain\/(answers|ask)/);
    assert.match(page, /What the AI knows today/);
    assert.match(page, /VersionHistory/);
  });
});

describe('the website import says only what is applied is used', () => {
  // Backend rule: a saved website import is an unchecked scrape; applying a field to the Brand Profile is the owner's approval.
  test('the panel tells the owner that applying is what lets the AI use it', () => {
    const panel = readFileSync(join(SRC, 'components/brand/WebsiteImportPanel.js'), 'utf8');
    assert.match(panel, /Only what you apply to your brand\s+profile is used by the AI/);
    assert.match(panel, /so the AI can use it/);
    assert.match(panel, /The AI will use it from now on/);
  });
});
