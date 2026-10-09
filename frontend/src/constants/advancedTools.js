// Step 26: Advanced tools - one quiet directory of the deeper, less frequently used pages, for people who want the detail behind the simple workflows.
// It is NOT a second navigation: it lists only pages that already exist, each one also stays in its own section's "More". Labels come from the navigation itself so they cannot drift;
// only the one-line description is written here. A normal person never needs to open this.
export const ADVANCED_GROUPS = [
  { key: 'optimization', title: 'Experiments and optimization', tools: [
    { href: '/analytics/experiments', does: 'Test one change at a time and see when a winner is real.' },
    { href: '/optimization', does: 'The full list of automatic ad changes, their approval levels and history.' },
  ] },
  { key: 'intelligence', title: 'Detailed intelligence', tools: [
    { href: '/content-dna', does: 'Everything the AI has measured about which posts work and why.' },
    { href: '/creative-dna', does: 'The full creative patterns found in your ads.' },
    { href: '/creative-intelligence', does: 'Detailed analysis of your Meta ad creative.' },
    { href: '/google-creative-intelligence', does: 'Detailed analysis of your Google ad copy.' },
    { href: '/google-intelligence', does: 'What your Google Search campaigns are really matching.' },
    { href: '/learning', does: 'The record of what the AI has learned, and from what.' },
    { href: '/health-score', does: 'Every Marketing Health score so far, area by area.' },
    { href: '/marketing-dashboard', does: 'The long-form marketing dashboard.' },
  ] },
  { key: 'planning', title: 'Campaign planning tools', tools: [
    { href: '/campaign-planner', does: 'Your saved campaign plans, and a standalone plan generator.' },
    { href: '/campaign-builder', does: 'Every campaign draft: review, edit, approve and publish.' },
  ] },
  { key: 'research', title: 'Research', tools: [
    { href: '/competitors', does: 'Competitors and the reports written about them.' },
    { href: '/customer-language', does: 'The words your customers use, collected for the AI.' },
    { href: '/marketing-audit', does: 'A full audit of your marketing, with its findings.' },
    { href: '/business-brain', does: 'What the AI knows about your business, version by version.' },
  ] },
  { key: 'diagnostics', title: 'Diagnostics', tools: [
    { href: '/settings/usage', does: 'Which pages and workflows are used, and which actions fail (owners and admins).' },
  ] },
];
