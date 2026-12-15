// Step 23: safe migration. Every address the app has ever had keeps working. This is the one place that says what happens to an old address:
//   redirect: true  - the old page is fully covered by a new place, so it sends the visitor there (query string and #section kept) and the old page body is gone
//   redirect: false - the old page still does something the new places do not (the reason says what), so it stays as a page; `use` is where new work should start
// Nothing is deleted: an entry with redirect:false is still reachable from the navigation (see constants/navigation.js).
export const LEGACY_ROUTES = [
  { from: '/experiments', to: '/analytics/experiments', redirect: true, label: 'Experiments' },
  { from: '/ads/experiments', to: '/analytics/experiments', redirect: true, label: 'Experiments' },
  { from: '/weekly-reports', to: '/analytics/reports', redirect: true, label: 'AI Weekly Report' },
  { from: '/cmo', to: '/dashboard#plan', redirect: true, label: 'AI CMO' },
  { from: '/brand-setup', to: '/dashboard#setup', redirect: true, label: 'Brand Setup' },
  { from: '/scheduler', to: '/content/library?type=posts', redirect: true, label: 'Scheduler' },
  { from: '/hooks', to: '/content/library?type=hooks', redirect: true, label: 'Hooks' },
  { from: '/captions', to: '/content/library?type=captions', redirect: true, label: 'Captions' },
  { from: '/scripts', to: '/content/library?type=scripts', redirect: true, label: 'Scripts' },
  { from: '/carousels', to: '/content/library?type=carousels', redirect: true, label: 'Carousels' },
  { from: '/videos', to: '/content/library?type=videos', redirect: true, label: 'Videos' },
  { from: '/creatives', to: '/content/library?type=images', redirect: true, label: 'Creative Studio' },
  { from: '/content-batches', to: '/content/library?type=batches', redirect: true, label: 'Content Batches' },
  { from: '/past-posts', to: '/content/library?type=past-posts', redirect: true, label: 'Past posts' },
  { from: '/meta-ads', to: '/ads/campaigns?view=manage&platform=meta', redirect: true, label: 'Meta Ads' },
  { from: '/google-ads', to: '/ads/campaigns?view=manage&platform=google', redirect: true, label: 'Google Ads' },
  { from: '/campaign-planner', to: '/ads/campaigns?view=plans', redirect: true, label: 'AI Campaign Planner' },
  { from: '/ads/create', to: '/ads/campaigns?view=drafts', redirect: true, label: 'Create campaign' }, // it was its own four-step page; Create campaign is the Drafts view now
  { from: '/campaign-builder', to: '/ads/campaigns?view=drafts', redirect: true, label: 'AI Campaign Builder' },
  { from: '/optimization', to: '/ads/campaigns?view=optimization', redirect: true, label: 'Automated Optimization' },
  { from: '/ad-copy', to: '/ads/creative?view=copy&platform=meta', redirect: true, label: 'Ad Copy' },
  { from: '/creative-intelligence', to: '/ads/creative?view=analysis&platform=meta', redirect: true, label: 'Creative Intelligence' },
  { from: '/creative-dna', to: '/ads/creative?view=dna&platform=meta', redirect: true, label: 'Creative DNA' },
  { from: '/google-creative-intelligence', to: '/ads/creative?view=analysis&platform=google', redirect: true, label: 'Google Ad Copy Intelligence' },
  { from: '/google-intelligence', to: '/ads/insights?view=search&platform=google', redirect: true, label: 'Google Search Intelligence' },
  { from: '/marketing-strategy', to: '/strategy', redirect: true, label: 'Marketing Strategy' },
  { from: '/content-strategy', to: '/strategy', redirect: true, label: 'Content Strategy' },
  { from: '/brand', to: '/settings?view=brand', redirect: true, label: 'Brand Profile' },
  { from: '/products', to: '/settings?view=products', redirect: true, label: 'Products' },
  // The Business Brain is the AI's own working copy of the business information, so it is no longer shown; the old address opens Brand & Business, where that information is edited.
  { from: '/business-brain', to: '/settings', redirect: true, label: 'Business Brain' },
  { from: '/brand-voice', to: '/settings?view=voice', redirect: true, label: 'Brand Voice' },
  { from: '/content/strategy', to: '/strategy', redirect: true, label: 'Strategy & voice' },
  { from: '/personas', to: '/settings?view=personas', redirect: true, label: 'Personas' },
  { from: '/competitors', to: '/settings?view=competitors', redirect: true, label: 'Competitors' },
  { from: '/customer-language', to: '/settings?view=language', redirect: true, label: 'Customer Language' },
  { from: '/social-accounts', to: '/settings/accounts?view=social', redirect: true, label: 'Social Accounts' },
  { from: '/profile', to: '/settings/profile', redirect: true, label: 'Your Profile' },
  // Preferences was only the AI-autonomy summary plus Your profile; the controls the summary described are in Ads > Optimization, so the old address opens Your profile.
  { from: '/settings/preferences', to: '/settings/profile', redirect: true, label: 'Preferences' },
  // Advanced tools only linked to pages that each have a place in their own section, so the directory is gone and its old address opens Settings.
  { from: '/settings/advanced', to: '/settings', redirect: true, label: 'Advanced tools' },
  // Listing, switching and creating businesses is one page now: Settings > Workspace.
  { from: '/workspace', to: '/settings/workspace', redirect: true, label: 'Your businesses' },
  { from: '/marketing-dashboard', to: '/analytics?view=metrics', redirect: true, label: 'Marketing Dashboard' },
  { from: '/health-score', to: '/analytics?view=health', redirect: true, label: 'Marketing Health Score' },
  { from: '/learning', to: '/insights?view=learning', redirect: true, label: 'Learning Loop' },
  { from: '/content-dna', to: '/insights?view=content-dna', redirect: true, label: 'Content DNA' },
];

export const legacyRoute = (pathname) => LEGACY_ROUTES.find((r) => r.from === pathname) || null;
