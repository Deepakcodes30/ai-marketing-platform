// What the quality check found, in words the person can act on. Used wherever generated or saved copy is shown: Create results, Drafts and the batch review.
// status: passed | needs_review | unjudged | failed | null (written by the person: no badge).
const LOOK = {
  passed: { label: 'Quality checked', cls: 'bg-emerald-50 text-emerald-700' },
  needs_review: { label: 'Needs your review', cls: 'bg-amber-50 text-amber-700' },
  unjudged: { label: 'Not quality-checked', cls: 'bg-gray-100 text-gray-600' },
  failed: { label: 'Blocked: unverified claim', cls: 'bg-danger-50 text-danger-600' },
};
export const qualityLabel = (status) => (LOOK[status] ? LOOK[status].label : null);
export const isBlocked = (status) => status === 'failed';

export default function QualityBadge({ status, reasons = [], editedAfterCheck = false }) {
  const look = LOOK[status];
  if (!look) return null;
  return (
    <span data-quality={status} className="inline-flex flex-col gap-0.5">
      <span className={`inline-block w-fit rounded-full px-2 py-0.5 text-xs font-medium ${look.cls}`}>{look.label}</span>
      {editedAfterCheck && status !== 'failed' && <span className="text-xs text-gray-500">You edited this after the check, so it needs another read.</span>}
      {status !== 'passed' && reasons.length > 0 && <span className="mt-0.5 flex flex-col gap-0.5 text-xs text-gray-600">{reasons.slice(0, 3).map((r, i) => <span key={i} data-reason>• {r}</span>)}</span>}
    </span>
  );
}

// Notes from the server about what it did not have (a product with no facts, no audience saved).
export function Notes({ notes }) {
  if (!notes || notes.length === 0) return null;
  return <div id="notes" className="mt-3 flex flex-col gap-0.5 text-xs text-gray-500">{notes.map((n, i) => <p key={i}>{n.message}</p>)}</div>;
}
