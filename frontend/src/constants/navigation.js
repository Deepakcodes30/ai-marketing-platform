// The app's navigation, as data. Step 2 of the UX consolidation: the sidebar shows six places (Home, Content, Ads, Inbox, Analytics) and Settings, and every
// existing page is still reachable - each one belongs to exactly one of them and appears in that section's second-level bar (see SectionNav).
//
// This file is pure (no React, no browser), so the rules below can be tested directly:
//   - a section's `href` is where its sidebar row goes; it is always one of its own pages
//   - an item's `href` also owns every page below it ("/personas" owns "/personas/new" and "/personas/[id]"), so a nested page highlights its section
//   - `more: true` items sit under "More" in the second-level bar instead of being shown as tabs
//   - no page belongs to two sections; pages that are not listed (login, signup, ...) do not use the app shell
// Nothing here renames or removes a route; later steps decide what is merged.

export const NAV_SECTIONS = [
  {
    key: 'home',
    label: 'Home',
    href: '/dashboard',
    items: [
      { href: '/dashboard', label: 'Overview' },
      { href: '/cmo', label: 'AI CMO' },
      { href: '/brand-setup', label: 'Brand Setup' },
      { href: '/marketing-goals', label: 'Marketing Goals', more: true },
      { href: '/marketing-strategy', label: 'Marketing Strategy', more: true },
      { href: '/marketing-audit', label: 'Marketing Audit', more: true },
    ],
  },
  {
    key: 'content',
    label: 'Content',
    href: '/content',
    items: [
      { href: '/content', label: 'Overview' },
      { href: '/content-calendar', label: 'Calendar' },
      { href: '/content/create', label: 'Create' },
      { href: '/content/drafts', label: 'Drafts' },
      { href: '/content/scheduled', label: 'Scheduled' },
      { href: '/content/published', label: 'Published' },
      { href: '/content/strategy', label: 'Strategy & voice', more: true },
      { href: '/content-strategy', label: 'Content Strategy', more: true },
      { href: '/content-pillars', label: 'Content Pillars', more: true },
      { href: '/brand-voice', label: 'Brand Voice', more: true },
      { href: '/content-batches', label: 'Content Batches', more: true },
      { href: '/scheduler', label: 'Scheduler', more: true },
      { href: '/past-posts', label: 'Past posts', more: true },
      { href: '/creatives', label: 'Creative Studio', more: true },
      { href: '/hooks', label: 'Hooks', more: true },
      { href: '/captions', label: 'Captions', more: true },
      { href: '/scripts', label: 'Scripts', more: true },
      { href: '/carousels', label: 'Carousels', more: true },
      { href: '/videos', label: 'Videos', more: true },
    ],
  },
  {
    key: 'ads',
    label: 'Ads',
    href: '/ads',
    items: [
      { href: '/ads', label: 'Overview' },
      { href: '/ads/campaigns', label: 'Campaigns' },
      { href: '/ads/creative', label: 'Creative' },
      { href: '/ads/insights', label: 'Insights' },
      { href: '/ads/create', label: 'Create campaign', more: true },
      { href: '/meta-ads', label: 'Meta Campaigns', more: true },
      { href: '/google-ads', label: 'Google Campaigns', more: true },
      { href: '/campaign-planner', label: 'AI Campaign Planner', more: true },
      { href: '/campaign-builder', label: 'AI Campaign Builder', more: true },
      { href: '/optimization', label: 'Automated Optimization', more: true },
      { href: '/ad-copy', label: 'Ad Copy', more: true },
      { href: '/creative-intelligence', label: 'Creative Intelligence', more: true },
      { href: '/creative-dna', label: 'Creative DNA', more: true },
      { href: '/google-creative-intelligence', label: 'Google Ad Copy Intelligence', more: true },
      { href: '/google-intelligence', label: 'Google Search Intelligence', more: true },
    ],
  },
  {
    key: 'inbox',
    label: 'Inbox',
    href: '/inbox',
    items: [{ href: '/inbox', label: 'Inbox' }],
  },
  {
    key: 'analytics',
    label: 'Analytics',
    href: '/analytics',
    items: [
      { href: '/analytics', label: 'Overview' },
      { href: '/analytics/content', label: 'Content' },
      { href: '/analytics/ads', label: 'Ads' },
      { href: '/analytics/audience', label: 'Audience' },
      { href: '/insights', label: 'AI Insights' },
      { href: '/analytics/reports', label: 'Reports' },
      { href: '/analytics/experiments', label: 'Experiments' },
      { href: '/marketing-dashboard', label: 'Marketing Dashboard', more: true },
      { href: '/health-score', label: 'Marketing Health Score', more: true },
      { href: '/learning', label: 'Learning Loop', more: true },
      { href: '/content-dna', label: 'Content DNA', more: true },
    ],
  },
  {
    key: 'settings',
    label: 'Settings',
    href: '/settings',
    items: [
      { href: '/settings', label: 'Brand & Business' },
      { href: '/settings/accounts', label: 'Connected accounts' },
      { href: '/settings/workspace', label: 'Workspace' },
      { href: '/settings/billing', label: 'Billing' },
      { href: '/settings/preferences', label: 'Preferences' },
      { href: '/profile', label: 'Your profile', more: true },
      { href: '/brand', label: 'Edit brand profile', more: true },
      { href: '/products', label: 'Products', more: true },
      { href: '/social-accounts', label: 'Manage social accounts', more: true },
      { href: '/business-brain', label: 'Business Brain', more: true },
      { href: '/personas', label: 'Personas', more: true },
      { href: '/competitors', label: 'Competitors', more: true },
      { href: '/customer-language', label: 'Customer Language', more: true },
      { href: '/workspace', label: 'Switch business', more: true },
      { href: '/settings/usage', label: 'Page usage', more: true },
      { href: '/settings/advanced', label: 'Advanced tools', more: true },
    ],
  },
];

// The sidebar order: the five working areas, then a divider, then Settings.
export const PRIMARY_SECTION_KEYS = ['home', 'content', 'ads', 'inbox', 'analytics'];
export const FOOTER_SECTION_KEYS = ['settings'];

const owns = (itemHref, pathname) => pathname === itemHref || pathname.startsWith(`${itemHref}/`);
const clean = (pathname) => {
  const p = String(pathname || '').split('?')[0].split('#')[0];
  return p.length > 1 && p.endsWith('/') ? p.slice(0, -1) : p;
};

// { section, item } for a pathname (the route pattern Next gives, e.g. "/personas/[id]", or a real path), or null for a page outside the app shell.
// The longest matching item wins, so "/brand-voice" is never mistaken for "/brand".
export const locate = (pathname) => {
  const p = clean(pathname);
  let best = null;
  for (const section of NAV_SECTIONS) {
    for (const item of section.items) {
      if (owns(item.href, p) && (!best || item.href.length > best.item.href.length)) best = { section, item };
    }
  }
  return best;
};

export const sectionForPath = (pathname) => (locate(pathname) || {}).section || null;

// What the second-level bar shows for the current page: the tabs, the entries under "More", and which one is current.
// A current page that lives under "More" is also shown as a tab, so the person can see where they are.
export const subNavFor = (pathname) => {
  const found = locate(pathname);
  if (!found || found.section.items.length < 2) return null;
  const { section, item } = found;
  const tabs = section.items.filter((i) => !i.more);
  const more = section.items.filter((i) => i.more);
  const currentInMore = item.more ? item : null;
  return {
    section,
    current: item,
    tabs: currentInMore ? [...tabs, currentInMore] : tabs,
    more: currentInMore ? more.filter((i) => i.href !== currentInMore.href) : more,
  };
};

export const sectionsByKeys = (keys) => keys.map((k) => NAV_SECTIONS.find((s) => s.key === k)).filter(Boolean);
