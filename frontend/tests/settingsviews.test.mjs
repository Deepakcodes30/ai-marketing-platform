import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const v = await import('../src/utils/settingsViews.js');
const { LEGACY_ROUTES } = await import('../src/constants/legacyRoutes.js');
const { redirectTarget } = await import('../src/utils/legacyRoutes.js');
const { NAV_SECTIONS, locate } = await import('../src/constants/navigation.js');
const SRC = join(import.meta.dirname, '..', 'src');
const read = (p) => readFileSync(join(SRC, p), 'utf8');
const hooksOf = (s) => [...new Set([...s.matchAll(/\buse[A-Z][A-Za-z]*(?:Query|Mutation)\b/g)].map((m) => m[0]))].sort();

// What each old page used before it became a view: its data hooks (so every save, upload, import and removal is still there) and where its address now leads.
const OLD = {
  '/brand': { file: 'BrandProfilePanel', page: 'brand/index.js', to: '/settings?view=brand', hooks: ['useGetBrandProfileOptionsQuery', 'useGetBrandProfileQuery', 'useGetOrganizationQuery', 'useUpdateBrandProfileMutation', 'useUploadBrandLogoMutation'] },
  '/products': { file: 'ProductsPanel', page: 'products/index.js', to: '/settings?view=products', hooks: ['useGetOrganizationQuery', 'useGetProductsQuery'] },
  '/brand-voice': { file: 'BrandVoicePanel', page: 'brand-voice/index.js', to: '/settings?view=voice', hooks: ['useGenerateBrandVoiceMutation', 'useGetBrandVoiceQuery', 'useUpsertBrandVoiceMutation'] },
  '/personas': { file: 'PersonasPanel', page: 'personas/index.js', to: '/settings?view=personas', hooks: ['useGetPersonasQuery'] },
  '/competitors': { file: 'CompetitorsPanel', page: 'competitors/index.js', to: '/settings?view=competitors', hooks: ['useCreateCompetitorMutation', 'useGetCompetitorsQuery'] },
  '/customer-language': { file: 'CustomerLanguagePanel', page: 'customer-language/index.js', to: '/settings?view=language', hooks: ['useAnalyzeCustomerLanguageMutation', 'useBulkCreateCustomerLanguageEntriesMutation', 'useCreateCustomerLanguageEntryMutation', 'useDeleteCustomerLanguageEntryMutation', 'useGetCustomerLanguageEntriesQuery', 'useGetCustomerLanguageReportsQuery'] },
  '/social-accounts': { file: 'SocialAccountsPanel', page: 'social-accounts/index.js', to: '/settings/accounts?view=social', hooks: ['useCaptureFollowerSnapshotsMutation', 'useDisconnectSocialAccountMutation', 'useGetConnectUrlMutation', 'useGetSocialAccountsQuery', 'useGetSocialProvidersQuery', 'usePauseSocialAccountMutation', 'useResumeSocialAccountMutation'] },
  '/profile': { file: 'ProfilePanel', page: 'profile.js', to: '/settings/profile', hooks: ['useChangePasswordMutation', 'useGetMeQuery', 'useGetOrganizationQuery', 'useUpdateProfileMutation'] },
};
const VIEWS_FOR = (path) => (path === '/settings' ? v.BRAND_VIEWS : path === '/settings/accounts' ? v.ACCOUNT_VIEWS : null);

describe('which view opens', () => {
  test('Brand & Business and Accounts hold the expected views; Preferences no longer exists', () => {
    assert.deepEqual(v.BRAND_VIEWS.map((x) => x.key), ['overview', 'brand', 'voice', 'products', 'personas', 'competitors', 'language']);
    assert.deepEqual(v.ACCOUNT_VIEWS.map((x) => x.key), ['overview', 'social', 'stores']); assert.equal(v.PREFERENCE_VIEWS, undefined); assert.equal(v.PREFERENCES_BASE, undefined);
  });
  test('an unknown or missing view opens the first one; a list value uses its first entry', () => {
    assert.equal(v.settingsView(v.BRAND_VIEWS, 'voice').key, 'voice'); assert.equal(v.settingsView(v.BRAND_VIEWS, 'brain').key, 'overview', 'the Business Brain has no view any more'); assert.equal(v.settingsView(v.BRAND_VIEWS, 'nope').key, 'overview'); assert.equal(v.settingsView(v.BRAND_VIEWS, undefined).key, 'overview');
    assert.equal(v.settingsView(v.ACCOUNT_VIEWS, ['social', 'x']).key, 'social'); 
  });
  test('addresses carry the view', () => { assert.equal(v.viewHref(v.BRAND_BASE, 'products'), '/settings?view=products'); assert.equal(v.viewHref(v.ACCOUNTS_BASE, 'social'), '/settings/accounts?view=social'); });
});

describe('every old Settings address still works and leads to its view', () => {
  for (const [from, o] of Object.entries(OLD)) {
    test(`${from} -> ${o.to}`, () => {
      const r = LEGACY_ROUTES.find((x) => x.from === from); assert.ok(r && r.redirect, from); assert.equal(r.to, o.to);
      assert.ok(existsSync(join(SRC, 'pages', o.page)), `${from} still has its page`); assert.match(read('pages/' + o.page), new RegExp(`<LegacyRedirect from="${from}"`));
      assert.equal(redirectTarget(from, {}, ''), o.to);
      const [path, qs] = o.to.split('?'); assert.equal(NAV_SECTIONS.find((s) => s.items.some((i) => i.href === path)).key, 'settings');
      const key = new URLSearchParams(qs).get('view'); if (key) assert.equal(v.settingsView(VIEWS_FOR(path), key).key, key); else assert.equal(VIEWS_FOR(path), null, `${path} is a page of its own, not a set of views`);
    });
  }
  test('the Business Brain is not shown: its old address opens Brand & Business, and no view, row or link names it', () => {
    const r = LEGACY_ROUTES.find((x) => x.from === '/business-brain'); assert.ok(r && r.redirect); assert.equal(r.to, '/settings'); assert.match(read('pages/business-brain/index.js'), /<LegacyRedirect from="\/business-brain"/);
    assert.ok(!v.BRAND_VIEWS.some((x) => /brain/i.test(x.key + x.label))); assert.ok(!existsSync(join(SRC, 'components/settings/panels/BusinessBrainPanel.js')));
    for (const f of ['pages/settings.js', 'utils/brandHub.js', 'components/home/CmoPlan.js', 'components/common/DecisionRecordPanel.js', 'components/content/create/DetailsStep.js', 'pages/inbox/index.js']) assert.ok(!/Business Brain/.test(read(f)), `${f} names the Business Brain`);
  });
  test('saved links keep their extra parameters and hash', () => { assert.equal(redirectTarget('/products', { q: 'x' }, '#top'), '/settings?view=products&q=x#top'); });
});

describe('nothing was lost: each panel keeps every data hook the old page used', () => {
  for (const [from, o] of Object.entries(OLD)) {
    // every hook the old page used is still there; a panel may have gained hooks since (Brand voice now also lists and applies suggestions)
    test(`${o.file} has the ${o.hooks.length} hooks of ${from}`, () => { const have = hooksOf(read(`components/settings/panels/${o.file}.js`)); for (const h of o.hooks) assert.ok(have.includes(h), `${o.file} lost ${h}`); if (o.file !== 'BrandVoicePanel') assert.deepEqual(have, o.hooks); });
  }
  test('panels carry only the body: no shell, no page header, no full-screen spinner, no guards of their own', () => {
    for (const o of Object.values(OLD)) { const t = read(`components/settings/panels/${o.file}.js`); assert.ok(!/AppLayout|<PageHeader|min-h-screen/.test(t), o.file); assert.ok(!/useAuthGuard\(|useWorkspaceGuard\(/.test(t), o.file); }
  });
});

describe('the host pages and navigation', () => {
  for (const [file, label, id] of [['settings.js', 'Brand views', 'brand-view'], ['settings/accounts.js', 'Account views', 'accounts-view']]) {
    test(`${file}: waits for the address, one set of chips, marks the open view`, () => { const t = read('pages/' + file); assert.match(t, /router\.isReady/); assert.match(t, new RegExp(`label="${label}"`)); assert.match(t, new RegExp(`id="${id}" data-view=\\{view\\.key\\}`)); });
  }
  test('the brand tab also owns the real pages that open from it, and the old addresses are not tabs', () => {
    const st = NAV_SECTIONS.find((s) => s.key === 'settings'); const brand = st.items.find((i) => i.href === '/settings');
    assert.equal(brand.label, 'Brand & Business'); for (const h of ['/personas', '/competitors', '/products']) assert.ok(brand.also.includes(h));
    assert.equal(locate('/personas/12').item.href, '/settings'); assert.equal(locate('/competitors/3').item.href, '/settings'); assert.equal(locate('/settings/accounts').item.href, '/settings/accounts');
    for (const from of Object.keys(OLD)) assert.ok(!st.items.some((i) => i.href === from), from);
    assert.ok(st.items.filter((i) => !i.more).length <= 6);
  });
  test('no screen links to an old Settings address any more', () => {
    for (const from of Object.keys(OLD)) for (const f of ['utils/brandHub.js', 'utils/settingsHub.js', 'utils/home.js', 'utils/healthWhy.js', 'pages/content/strategy.js', 'components/home/Learned.js', 'pages/ads/create.js']) assert.ok(!new RegExp(`['"\\x60]${from}['"\\x60?#]`).test(read(f)), `${f} still links to ${from}`);
  });
});
