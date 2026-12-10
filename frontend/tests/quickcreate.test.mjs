import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const q = await import('../src/utils/quickCreate.js');
const { NAV_SECTIONS } = await import('../src/constants/navigation.js');
const SRC = join(import.meta.dirname, '..', 'src');
const read = (p) => readFileSync(join(SRC, p), 'utf8');

describe('the Create shortcut', () => {
  test('four doors: Content, Carousel, Video, Ad campaign', () => { assert.deepEqual(q.QUICK_CREATE.map((x) => x.label), ['Content', 'Carousel', 'Video', 'Ad campaign']); });
  test('every door is a link into an existing workflow page', () => {
    const pages = new Set(NAV_SECTIONS.flatMap((s) => s.items.flatMap((i) => [i.href, ...(i.also || [])])));
    for (const x of q.QUICK_CREATE) { const path = x.href.split('?')[0]; assert.ok(pages.has(path), `${path} is a real page`); assert.ok(read(`pages${path}.js`).length > 500, path); }
  });
  test('no little generators are offered globally', () => { for (const x of q.QUICK_CREATE) assert.ok(!/hook|caption|script/i.test(x.label + x.href), x.label); });
  test('it appears on every page: Inbox, Analytics and Settings too', () => {
    for (const k of ['home', 'content', 'ads', 'inbox', 'analytics', 'settings', undefined]) assert.equal(q.showQuickCreate(k), true, String(k));
  });
  test('?type= is accepted only for the three content types', () => {
    assert.equal(q.typeFromQuery('carousel'), 'carousel'); assert.equal(q.typeFromQuery(['video', 'post']), 'video'); assert.equal(q.typeFromQuery('post'), 'post');
    for (const bad of ['ad', 'hook', '', undefined, null, '<script>', 'POST']) assert.equal(q.typeFromQuery(bad), null, String(bad));
  });
});

describe('where it lives', () => {
  const shell = read('components/layout/AppLayout.js'); const menu = read('components/layout/CreateMenu.js'); const page = read('pages/content/create.js');
  test('the app shell shows it for those sections, in the sidebar and the phone top bar', () => { assert.equal((shell.match(/<CreateMenu/g) || []).length, 2); assert.match(shell, /showQuickCreate\(currentSection && currentSection\.key\)/); assert.ok(!/QUICK_CREATE_SECTIONS/.test(read('utils/quickCreate.js'))); });
  test('the menu is accessible and closes on Escape, outside click and navigation', () => { assert.match(menu, /aria-haspopup="menu"/); assert.match(menu, /aria-expanded/); assert.match(menu, /role="menu"/); assert.match(menu, /Escape/); assert.match(menu, /mousedown/); assert.match(menu, /router\.asPath/); });
  test('an old Create content link with a type goes to the matching Library tab; the form starts once the accounts are known, and only once', () => {
    assert.match(page, /typeFromQuery\(router\.query\.type\)/); assert.match(page, /router\.replace\(createHref\(preset\)\)/);
    const flow = read('components/content/create/CreateFlow.js'); assert.match(flow, /started\.current/); assert.match(flow, /settled\(accountsQuery\)/);
  });
  test('the sidebar is unchanged: still six rows, and Create is not one of them', () => { assert.equal(NAV_SECTIONS.length, 6); assert.ok(!NAV_SECTIONS.some((s) => /create/i.test(s.label))); });
  test('the generators and the existing Create pages are untouched', () => { for (const p of ['components/content/library/HooksPanel.js', 'components/content/library/CaptionsPanel.js', 'components/content/library/ScriptsPanel.js', 'pages/ads/create.js', 'components/content/library/ImagesPanel.js']) assert.ok(read(p).length > 500, p); });
});
