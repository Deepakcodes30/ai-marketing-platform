// Step 25: the pages whose use is watched before anyone decides to retire them. Each says where its job lives now. Nothing here removes or hides a page:
// this list only decides which rows the "Page usage" view shows and what it calls them.
export const OBSERVED_PAGES = [
  { route: '/hooks', label: 'Hooks', now: 'Content → Library' },
  { route: '/captions', label: 'Captions', now: 'Content → Library' },
  { route: '/scripts', label: 'Scripts', now: 'Content → Library' },
  { route: '/carousels', label: 'Carousels', now: 'Content → Library' },
  { route: '/videos', label: 'Videos', now: 'Content → Library' },
  { route: '/content-batches', label: 'Content Batches (old address)', now: 'Content → Library' },
  { route: '/content-strategy', label: 'Content Strategy (old address)', now: 'Home → Marketing and content strategy' },
  { route: '/content-pillars', label: 'Content Pillars', now: 'Content → Content Pillars' },
  { route: '/brand-voice', label: 'Brand Voice (old address)', now: 'Settings → Brand & Business → Brand voice' },
  { route: '/content/strategy', label: 'Strategy & voice (old address)', now: 'Home → Marketing and content strategy' },
  { route: '/ad-copy', label: 'Ad Copy', now: 'Ads → Creative' },
  { route: '/campaign-planner', label: 'AI Campaign Planner', now: 'Ads → Campaigns' },
  { route: '/campaign-builder', label: 'AI Campaign Builder', now: 'Ads → Campaigns' },
  { route: '/creative-dna', label: 'Creative DNA', now: 'Ads → Creative' },
  { route: '/creative-intelligence', label: 'Creative Intelligence', now: 'Ads → Creative' },
  { route: '/google-intelligence', label: 'Google Search Intelligence', now: 'Ads → Insights' },
  { route: '/google-creative-intelligence', label: 'Google Ad Copy Intelligence', now: 'Ads → Creative' },
  { route: '/experiments', label: 'Experiments (old address)', now: 'Analytics → Experiments' },
  { route: '/ads/experiments', label: 'Ads → Experiments (old address)', now: 'Analytics → Experiments' },
  { route: '/business-brain', label: 'Business Brain (old address)', now: 'Settings → Brand & Business' },
  { route: '/content-dna', label: 'Content DNA', now: 'Analytics → AI Insights → Content DNA' },
  { route: '/learning', label: 'Learning Loop', now: 'Analytics → AI Insights → Learning loop' },
  { route: '/health-score', label: 'Marketing Health Score', now: 'Analytics → Overview → Health history' },
  { route: '/weekly-reports', label: 'AI Weekly Report (old address)', now: 'Analytics → Reports' },
  { route: '/cmo', label: 'AI CMO (old address)', now: 'Home → AI CMO plan' },
  { route: '/brand-setup', label: 'Brand Setup (old address)', now: 'Home → Set up your business' },
  { route: '/marketing-audit', label: 'Marketing Audit', now: 'Home' },
  { route: '/marketing-strategy', label: 'Marketing Strategy (old address)', now: 'Home → Marketing and content strategy' },
  { route: '/marketing-dashboard', label: 'Marketing Dashboard', now: 'Analytics → Overview → All metrics' },
];

// The two main workflows, followed from the page where they start to the action that finishes them. Names are the API endpoint names the app already uses.
export const WORKFLOWS = [
  { key: 'content', label: 'Create content', start: '/content/create', steps: [{ label: 'Generated something', actions: ['generateHooks', 'generateCaptions', 'generateScript', 'generateCarousel', 'generateVideo'] }, { label: 'Scheduled or posted', actions: ['createSocialPostFromCaption'] }] },
  { key: 'campaign', label: 'Create campaign', start: '/ads/campaigns', steps: [{ label: 'Planned', actions: ['generateCampaignPlan', 'generateGoogleCampaignPlan'] }, { label: 'Built a draft', actions: ['generateCampaignDraft'] }, { label: 'Approved', actions: ['approveCampaignDraft'] }] },
];
