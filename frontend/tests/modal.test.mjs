// A popup must never be taller than the screen, and its body must scroll, or on a phone the submit button is unreachable.
// (The real-browser proof is tests/e2e/modal_scroll_e2e.py; this keeps the rules from being quietly removed.)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const read = (p) => readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8');
const walk = (dir) => readdirSync(dir).flatMap((f) => { const p = join(dir, f); return statSync(p).isDirectory() ? walk(p) : p.endsWith('.js') ? [p] : []; });

test('the shared Modal limits its height to the screen and scrolls its body, with the header kept in view', () => {
  const src = read('components/common/Modal.js');
  assert.match(src, /max-h-full/, 'panel is never taller than the screen');
  assert.match(src, /flex-col/, 'header and body are stacked so the body can take the rest');
  assert.match(src, /data-modal-body[^>]*overflow-y-auto|overflow-y-auto[^>]*data-modal-body/, 'the body scrolls');
  assert.match(src, /min-h-0/, 'the body can shrink (without this a flex child refuses to scroll)');
  assert.match(src, /shrink-0[^>]*>\s*<h2|<div className="flex shrink-0/, 'the header does not shrink away');
  assert.doesNotMatch(src, /rounded-2xl bg-white p-6 shadow-xl/, 'the old unscrollable panel is gone');
});

test('every popup in the app is built on the shared Modal (no hand-made full-screen overlays that could skip the scrolling)', () => {
  const root = new URL('../src', import.meta.url).pathname;
  const overlays = walk(root).filter((f) => /className=[\"'`{][^>]*\bfixed inset-0\b/.test(readFileSync(f, 'utf8')) && !f.endsWith('common/Modal.js'));
  // the mobile navigation drawer is a side panel with its own scrolling list, not a form
  assert.deepEqual(overlays.map((f) => f.slice(root.length + 1)), ['components/layout/AppLayout.js']);
});

test('nothing inside a popup keeps a second, nested scroll area on phones', () => {
  const src = read('pages/content-calendar/index.js');
  assert.doesNotMatch(src, /grid max-h-\[28rem\][^"]*overflow-y-auto/, 'no popup on the calendar holds a grid with its own scroll on phones');
  assert.doesNotMatch(src, /AutoGenerateModal/, 'batch generation is no longer a popup on the calendar: it lives on the Library batches screen');
});

test('the small attention panel also fits a short screen', () => {
  assert.match(read('components/layout/AttentionBell.js'), /data-attention-panel className=\{`[^`]*max-h-\[calc\(100vh-5rem\)\][^`]*overflow-y-auto/);
});

test('the + on a calendar day is visible without hovering on a phone', () => {
  assert.match(read('pages/content-calendar/index.js'), /md:opacity-0 md:group-hover:opacity-100/);
});
