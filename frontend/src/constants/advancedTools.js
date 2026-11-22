// Step 26: Advanced tools - one quiet directory of the deeper, less frequently used pages, for people who want the detail behind the simple workflows.
// It is NOT a second navigation: it lists only pages that already exist, each one also stays in its own section's "More". Labels come from the navigation itself so they cannot drift;
// only the one-line description is written here. A normal person never needs to open this.
export const ADVANCED_GROUPS = [
  { key: 'optimization', title: 'Experiments and optimization', tools: [
    { href: '/analytics/experiments', does: 'Test one change at a time and see when a winner is real.' },
    { href: '/ads/campaigns?view=optimization', label: 'Automated Optimization', does: 'The full list of automatic ad changes, their approval levels and history.' },
  ] },
  { key: 'intelligence', title: 'Detailed intelligence', tools: [
    { href: '/insights?view=content-dna', label: 'Content DNA', does: 'Everything the AI has measured about which posts work and why.' },
    { href: '/ads/creative?view=dna&platform=meta', label: 'Creative DNA', does: 'The full creative patterns found in your ads.' },
    { href: '/ads/creative?view=analysis&platform=meta', label: 'Creative Intelligence', does: 'Detailed analysis of your Meta ad creative.' },
    { href: '/ads/creative?view=analysis&platform=google', label: 'Google Ad Copy Intelligence', does: 'Detailed analysis of your Google ad copy.' },
    { href: '/ads/insights?view=search&platform=google', label: 'Google Search Intelligence', does: 'What your Google Search campaigns are really matching.' },
    { href: '/insights?view=learning', label: 'Learning Loop', does: 'The record of what the AI has learned, and from what.' },
    { href: '/analytics?view=health', label: 'Marketing Health Score', does: 'Every Marketing Health score so far, area by area.' },
    { href: '/analytics?view=metrics', label: 'Marketing Dashboard', does: 'The long-form marketing dashboard.' },
  ] },
  { key: 'planning', title: 'Campaign planning tools', tools: [
    { href: '/ads/campaigns?view=plans', label: 'AI Campaign Planner', does: 'Your saved campaign plans, and a standalone plan generator.' },
    { href: '/ads/campaigns?view=drafts', label: 'AI Campaign Builder', does: 'Every campaign draft: review, edit, approve and publish.' },
  ] },
  { key: 'research', title: 'Research', tools: [
    { href: '/settings?view=competitors', label: 'Competitors', does: 'Competitors and the reports written about them.' },
    { href: '/settings?view=language', label: 'Customer Language', does: 'The words your customers use, collected for the AI.' },
    { href: '/marketing-audit', does: 'A full audit of your marketing, with its findings.' },
    { href: '/settings?view=brain', label: 'Business Brain', does: 'What the AI knows about your business, version by version.' },
  ] },
  { key: 'diagnostics', title: 'Diagnostics', tools: [
    { href: '/settings/usage', does: 'Which pages and workflows are used, and which actions fail (owners and admins).' },
  ] },
];
