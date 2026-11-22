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
      { href: '/strategy', label: 'Strategy' },
      { href: '/marketing-goals', label: 'Goals' },
      { href: '/marketing-audit', label: 'Marketing Audit' },
    ],
  },
  {
    key: 'content',
    label: 'Content',
    href: '/content',
    items: [
      { href: '/content', label: 'Overview', also: ['/content/create'] }, // Create content is the button on the page and in the global Create menu, not a tab
      { href: '/content-calendar', label: 'Calendar' },
      { href: '/content/drafts', label: 'Drafts' },
      { href: '/content/scheduled', label: 'Scheduled' },
      { href: '/content/published', label: 'Published' },
      { href: '/content/library', label: 'Library' },
      { href: '/content/strategy', label: 'Strategy & voice', more: true },
      { href: '/content-pillars', label: 'Content Pillars', more: true },
      { href: '/brand-voice', label: 'Brand Voice', more: true },
    ],
  },
  {
    key: 'ads',
    label: 'Ads',
    href: '/ads',
    items: [
      { href: '/ads', label: 'Overview', also: ['/ads/create'] }, // Create campaign is the button on every Ads page and in the global Create menu, not a tab
      { href: '/ads/campaigns', label: 'Campaigns' },
      { href: '/ads/creative', label: 'Creative' },
      { href: '/ads/insights', label: 'Insights' },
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
    ],
  },
  {
    key: 'settings',
    label: 'Settings',
    href: '/settings',
    items: [
      // `also` lists the addresses of pages that still exist below this one (a persona's page, a product's edit form): they highlight Settings and this tab.
      { href: '/settings', label: 'Brand & Business', also: ['/personas', '/competitors', '/products'] },
      { href: '/settings/accounts', label: 'Connected accounts' },
      { href: '/settings/workspace', label: 'Workspace' },
      { href: '/settings/billing', label: 'Billing' },
      { href: '/settings/preferences', label: 'Preferences' },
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
      for (const h of [item.href, ...(item.also || [])]) {
        if (owns(h, p) && (!best || h.length > best.len)) best = { section, item, len: h.length };
      }
    }
  }
  return best && { section: best.section, item: best.item };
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
