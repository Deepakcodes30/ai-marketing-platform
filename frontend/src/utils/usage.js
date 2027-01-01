// Step 25: observation before deletion. Pure functions for what the app records (page visits, action outcomes) and for reading the summary back.
// Evidence only: nothing here hides, redirects or removes a page. Never stores a query string, a page's content or anything a person typed.
import { OBSERVED_PAGES, WORKFLOWS } from '../constants/observedPages';

const PUBLIC = ['/', '/login', '/signup', '/forgot-password', '/reset-password', '/verify-email', '/privacy-policy', '/_error', '/404'];
export const IGNORED_ACTIONS = ['recordUsage', 'getUsageSummary', 'refreshToken', 'login', 'logout', 'signup', 'verifyEmail', 'resendVerification', 'forgotPassword', 'resetPassword', 'getMe'];

// One well-formed event or null. Routes are patterns without query or #hash; actions are endpoint names.
export const sanitizeEvent = (e) => {
  if (!e || typeof e !== 'object') return null;
  const status = e.status === 'ok' || e.status === 'error' ? e.status : null;
  if (e.kind === 'route') {
    const name = String(e.name || '').split('?')[0].split('#')[0];
    if (!/^\/[A-Za-z0-9/_\-.[\]]{0,118}$/.test(name) || PUBLIC.includes(name) || /^\/admin(\/|$)/.test(name)) return null; // the Admin panel is not part of any workspace
    return { kind: 'route', name, status: null };
  }
  if (e.kind === 'action') {
    const name = String(e.name || '');
    if (!/^[A-Za-z][A-Za-z0-9_]{0,99}$/.test(name) || IGNORED_ACTIONS.includes(name) || /^admin[A-Z]/.test(name)) return null;
    return { kind: 'action', name, status };
  }
  return null;
};

// A small queue: events wait here and go out in batches. A failed send is tried a few times and then dropped, so observation can never pile up or get in the way.
export const createRecorder = ({ send, max = 100, batch = 25, maxFailures = 3 } = {}) => {
  let queue = []; let sending = false; let failures = 0;
  const add = (event, organizationId = null) => {
    const clean = sanitizeEvent(event); if (!clean) return false;
    queue.push({ ...clean, organizationId }); if (queue.length > max) queue = queue.slice(-max);
    return true;
  };
  // currentOrg fills in events recorded before a workspace was known (a bookmarked page opens first, the workspace loads after).
  const flush = async (currentOrg) => {
    if (sending || !currentOrg) return 0;
    const ready = queue.filter((q) => (q.organizationId || currentOrg) === currentOrg).slice(0, batch);
    if (ready.length === 0) return 0;
    sending = true;
    try {
      await send(currentOrg, ready.map(({ kind, name, status }) => ({ kind, name, status })));
      queue = queue.filter((q) => !ready.includes(q)); failures = 0; return ready.length;
    } catch (e) {
      failures += 1; if (failures >= maxFailures) { queue = queue.filter((q) => !ready.includes(q)); failures = 0; } return 0;
    } finally { sending = false; }
  };
  return { add, flush, size: () => queue.length, clear: () => { queue = []; failures = 0; } };
};

// What an RTK Query action means for observation: a finished mutation, or a request that failed. Anything else (loading, cached, cancelled) is not an event.
export const eventFromApiAction = (action, reducerPath = 'api') => {
  const type = action && action.type; if (typeof type !== 'string' || !type.startsWith(`${reducerPath}/execute`)) return null;
  const meta = action.meta || {}; const arg = meta.arg || {}; const name = arg.endpointName; if (!name) return null;
  const isMutation = type.startsWith(`${reducerPath}/executeMutation`);
  if (type.endsWith('/fulfilled')) return isMutation ? { kind: 'action', name, status: 'ok' } : null;
  if (type.endsWith('/rejected')) { if (meta.condition || meta.aborted) return null; return { kind: 'action', name, status: 'error' }; }
  return null;
};

// ---- reading the summary back

const dayName = (iso) => { const d = new Date(iso || ''); return Number.isNaN(d.getTime()) ? null : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }); };
const find = (items, kind, name) => (items || []).find((i) => i.kind === kind && i.name === name) || null;

// One row per watched page. A page with no visits is said to have none in the window; it is never called unused, because a quiet window is not proof.
export const pageUsage = (summary) => {
  if (!summary || !Array.isArray(summary.items)) return null;
  const days = summary.days || 30;
  const rows = OBSERVED_PAGES.map((p) => {
    const hit = find(summary.items, 'route', p.route);
    return { route: p.route, label: p.label, now: p.now, visits: hit ? hit.total : 0, people: hit ? hit.people : 0, last: hit ? dayName(hit.lastAt) : null, note: hit ? `${hit.total} ${hit.total === 1 ? 'visit' : 'visits'} by ${hit.people} ${hit.people === 1 ? 'person' : 'people'}, last ${dayName(hit.lastAt) || 'recently'}` : `No visits in the last ${days} days` };
  }).sort((a, b) => b.visits - a.visits || a.label.localeCompare(b.label));
  return { days, rows, visited: rows.filter((r) => r.visits > 0).length, quiet: rows.filter((r) => r.visits === 0).length, total: summary.items.length };
};

// Each workflow from where it starts to where it ends: visits to the start page, then how many times each step's action succeeded, and errors.
export const workflowUsage = (summary) => {
  if (!summary || !Array.isArray(summary.items)) return null;
  return WORKFLOWS.map((w) => {
    const start = find(summary.items, 'route', w.start);
    const steps = w.steps.map((s) => {
      const hits = s.actions.map((a) => find(summary.items, 'action', a)).filter(Boolean);
      return { label: s.label, done: hits.reduce((n, h) => n + h.total - h.errors, 0), errors: hits.reduce((n, h) => n + h.errors, 0) };
    });
    return { key: w.key, label: w.label, started: start ? start.total : 0, people: start ? start.people : 0, steps, finished: steps[steps.length - 1].done };
  });
};

// Actions that failed, worst first, so a broken feature is noticed before anyone judges the page "unused".
export const failingActions = (summary) => (!summary || !Array.isArray(summary.items) ? null : summary.items.filter((i) => i.kind === 'action' && i.errors > 0).sort((a, b) => b.errors - a.errors).slice(0, 8).map((i) => ({ name: i.name, errors: i.errors, total: i.total })));
