import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const { LIBRARY_KINDS, libraryKind, libraryHref } = await import('../src/utils/library.js');
const { LEGACY_ROUTES, legacyRoute } = await import('../src/constants/legacyRoutes.js');
const { NAV_SECTIONS, locate } = await import('../src/constants/navigation.js');
const SRC = join(import.meta.dirname, '..', 'src');
const read = (p) => readFileSync(join(SRC, p), 'utf8');
const hooksOf = (s) => [...new Set([...s.matchAll(/\buse[A-Z][A-Za-z]*(?:Query|Mutation)\b/g)].map((m) => m[0]))].sort();

// What each page used before it became a Library panel: the data hooks it used (so every list, generator, edit and delete is still there) and a heading it showed.
const OLD = {
  posts: { old: '/scheduler', file: 'PostsPanel', heading: 'Your posts', hooks: ['useApproveSocialPostMutation', 'useDeleteSocialPostMutation', 'useGetCarouselsQuery', 'useGetCreativesQuery', 'useGetSocialAccountsQuery', 'useGetSocialPostsQuery', 'useGetVideosQuery', 'usePublishSocialPostNowMutation', 'useRejectSocialPostMutation', 'useUpdateSocialPostMutation'] },
  hooks: { old: '/hooks', file: 'HooksPanel', heading: 'Your hook library', hooks: ['useBulkCreateHooksMutation', 'useDeleteHookMutation', 'useGenerateHooksMutation', 'useGetHooksQuery', 'useUpdateHookMutation'] },
  captions: { old: '/captions', file: 'CaptionsPanel', heading: 'Your caption library', hooks: ['useBulkCreateCaptionsMutation', 'useDeleteCaptionMutation', 'useGenerateCaptionsMutation', 'useGetCaptionsQuery', 'useGetHooksQuery', 'useUpdateCaptionMutation'] },
  scripts: { old: '/scripts', file: 'ScriptsPanel', heading: 'Your script library', hooks: ['useCreateScriptMutation', 'useDeleteScriptMutation', 'useGenerateScriptMutation', 'useGetHooksQuery', 'useGetOrganizationQuery', 'useGetScriptsQuery'] },
  carousels: { old: '/carousels', file: 'CarouselsPanel', heading: 'Your carousels', hooks: ['useDeleteCarouselMutation', 'useGenerateCarouselMutation', 'useGetCarouselsQuery', 'useGetContentPillarsQuery', 'useGetProductsQuery'] },
  videos: { old: '/videos', file: 'VideosPanel', heading: 'Your videos', hooks: ['useDeleteVideoMutation', 'useGenerateVideoMutation', 'useGetVideosQuery'] },
  images: { old: '/creatives', file: 'ImagesPanel', heading: 'Your creative library', hooks: ['useDeleteCreativeMutation', 'useGenerateCreativeMutation', 'useGetContentPillarsQuery', 'useGetCreativesQuery', 'useGetProductsQuery', 'useMarkCreativeReviewedMutation', 'useRegenerateCreativeMutation', 'useReviseCreativeMutation'] },
  batches: { old: '/content-batches', file: 'BatchesPanel', hooks: null },
  'past-posts': { old: '/past-posts', file: 'PastPostsPanel', hooks: ['useDeleteExternalPostMutation', 'useGetExternalPostsQuery', 'useImportExternalPostsMutation', 'useSyncExternalPostsMutation'] },
};

describe('which kind opens', () => {
  test('nine kinds, posts first; an unknown or missing type opens posts', () => {
    assert.deepEqual(LIBRARY_KINDS.map((k) => k.key), ['posts', 'hooks', 'captions', 'scripts', 'carousels', 'videos', 'images', 'batches', 'past-posts']);
    assert.equal(libraryKind('hooks').key, 'hooks'); assert.equal(libraryKind(['videos', 'x']).key, 'videos'); assert.equal(libraryKind('nope').key, 'posts'); assert.equal(libraryKind(undefined).key, 'posts'); assert.equal(libraryKind('').key, 'posts');
    assert.equal(libraryHref('hooks'), '/content/library?type=hooks');
  });
  test('every kind has a label, a note and a panel', () => { for (const k of LIBRARY_KINDS) { assert.ok(k.label && k.note, k.key); assert.ok(OLD[k.key], k.key); assert.ok(existsSync(join(SRC, 'components/content/library', `${OLD[k.key].file}.js`)), k.key); } });
});

describe('nothing the old pages did was lost', () => {
  for (const [key, o] of Object.entries(OLD)) {
    test(`${key}: the panel uses the same data hooks the ${o.old} page used`, () => {
      // the Posts, Carousels and Videos tabs show the Create content form (CreateFlow and its parts), which now holds the generator hooks the old pages had
      const own = read(`components/content/library/${o.file}.js`);
      const s = ['posts', 'carousels', 'videos'].includes(key) ? [own, ...['CreateFlow', 'MediaUpload', 'DetailsStep', 'Results'].map((f) => read(`components/content/create/${f}.js`))].join('\n') : own;
      if (o.hooks && ['posts', 'carousels', 'videos'].includes(key)) { const have = hooksOf(s); for (const h of o.hooks) assert.ok(have.includes(h) || h === 'useGenerateBrandVoiceMutation', `${o.file} still has ${h}`); }
      else if (o.hooks) assert.deepEqual(hooksOf(s), o.hooks);
      else assert.ok(hooksOf(s).length >= 14, 'the batch panel keeps its 14 data hooks');
      if (o.heading) assert.ok(s.includes(o.heading), o.heading);
    });
    test(`${key}: it is a panel, not a page - no layout, no header, no sign-in guard of its own`, () => {
      const s = read(`components/content/library/${o.file}.js`);
      assert.ok(!/AppLayout|<PageHeader|useAuthGuard|useWorkspaceGuard/.test(s)); assert.match(s, /state\.workspace\.activeOrganizationId/); assert.match(s, /data-panel-intro/);
    });
    test(`${key}: ${o.old} is a redirect to it, and it is kept as an old address`, () => {
      const r = legacyRoute(o.old); assert.ok(r && r.redirect, o.old); assert.equal(r.to, `/content/library?type=${key}`);
      assert.match(read(`pages${o.old}/index.js`), new RegExp(`<LegacyRedirect from="${o.old}" />`));
    });
  }
});

describe('the Library page', () => {
  const s = read('pages/content/library.js');
  test('guards, waits for the address before choosing a panel, and marks the open kind', () => {
    assert.match(s, /useAuthGuard/); assert.match(s, /useWorkspaceGuard/); assert.match(s, /router\.isReady/); assert.match(s, /<ViewChips/); assert.match(s, /label="Library types"/); assert.match(read('components/common/ViewChips.js'), /aria-current/); assert.match(s, /libraryKind\(router\.query\.type\)/);
  });
  test('one primary action, and one panel mounted at a time', () => {
    assert.equal((s.match(/primary=\{\{/g) || []).length, 1); assert.match(s, /<Panel key=\{kind\.key\} \/>/); // keyed, so each tab remounts and one kind never shows another's form; for (const o of Object.values(OLD)) assert.match(s, new RegExp(`<?${o.file}\\b`), o.file);
  });
  test('it is a Content tab, and the moved pages are no longer in the navigation', () => {
    const content = NAV_SECTIONS.find((x) => x.key === 'content');
    assert.deepEqual(content.items.filter((i) => !i.more).map((i) => i.label).slice(-2), ['Library', 'Content Pillars']); assert.deepEqual(content.items.filter((i) => i.more).map((i) => i.href), []);
    for (const o of Object.values(OLD)) assert.ok(!NAV_SECTIONS.some((sec) => sec.items.some((i) => i.href === o.old)), o.old); assert.equal(locate('/content/library').section.key, 'content');
  });
  test('the posts the library lists link to the Library for editing, and Home and the overview link to its panels', () => {
    assert.match(read('components/content/PostList.js'), /content\/library\?type=posts/); assert.match(read('utils/home.js'), /content\/library\?type=batches/); assert.match(read('pages/content/index.js'), /content\/library\?type=batches/);
    for (const r of LEGACY_ROUTES.filter((x) => x.to && x.to.startsWith('/content/library'))) assert.ok(LIBRARY_KINDS.some((k) => r.to.endsWith(`type=${k.key}`)), r.to);
  });
});
