// Step 23: safe migration. Every address the app has ever had keeps working. This is the one place that says what happens to an old address:
//   redirect: true  - the old page is fully covered by a new place, so it sends the visitor there (query string and #section kept) and the old page body is gone
//   redirect: false - the old page still does something the new places do not (the reason says what), so it stays as a page; `use` is where new work should start
// Nothing is deleted: an entry with redirect:false is still reachable from the navigation (see constants/navigation.js).
export const LEGACY_ROUTES = [
  { from: '/experiments', to: '/analytics/experiments', redirect: true, label: 'Experiments' },
  { from: '/ads/experiments', to: '/analytics/experiments', redirect: true, label: 'Experiments' },
  { from: '/weekly-reports', to: '/analytics/reports', redirect: true, label: 'AI Weekly Report' },
  { from: '/marketing-strategy', to: '/strategy', redirect: true, label: 'Marketing Strategy' },
  { from: '/content-strategy', to: '/strategy', redirect: true, label: 'Content Strategy' },
  { from: '/campaign-planner', use: '/ads?create=campaign', redirect: false, reason: 'keeps the saved plans list and deleting a plan, which the guided flow does not have' },
  { from: '/campaign-builder', use: '/ads?create=campaign', redirect: false, reason: 'holds draft review, approval and publishing of every campaign draft' },
  { from: '/health-score', use: '/analytics#health', redirect: false, reason: 'keeps the full history of past scores' },
  { from: '/carousels', use: '/content/create?type=carousel', redirect: false, reason: 'lists and manages the carousels already generated' },
  { from: '/videos', use: '/content/create?type=video', redirect: false, reason: 'lists and manages the videos already generated' },
];

export const legacyRoute = (pathname) => LEGACY_ROUTES.find((r) => r.from === pathname) || null;
