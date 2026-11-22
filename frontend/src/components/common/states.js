import Link from 'next/link';

// The three states every block and page shares, so loading, empty and failed look the same everywhere.

// Loading: grey bars where the content will be. Never a blank gap, never a full-page spinner for one block.
export function Skeleton({ lines = 3 }) {
  return (
    <div className="animate-pulse space-y-2.5" role="status" aria-label="Loading">
      {Array.from({ length: lines }).map((_, i) => <div key={i} className={`h-3.5 rounded bg-gray-200 ${i === lines - 1 ? 'w-2/3' : 'w-full'}`} />)}
    </div>
  );
}

const ACTION = 'mt-3 inline-flex items-center rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-sm font-medium text-primary-700 shadow-sm transition hover:border-primary-300 hover:bg-primary-50';
function Action({ action }) {
  if (!action) return null;
  return action.href
    ? <Link href={action.href} data-empty-action className={ACTION}>{action.label}</Link>
    : <button type="button" data-empty-action onClick={action.onClick} disabled={action.disabled} className={`${ACTION} disabled:opacity-50`}>{action.label}</button>;
}

// Empty: say what is missing, then give the one next step if there is one.
export function EmptyState({ children, action }) {
  return <div data-state="empty" className="border-l-2 border-gray-200 py-1 pl-3"><p className="text-sm text-gray-500">{children}</p><Action action={action} /></div>;
}

// The server's database is behind the app (a migration was never run). Whoever runs the server needs the exact fix; a customer only needs to know it is not their
// doing and that retrying will not help.
export const isOutdated = (error) => !!error && error.status === 503 && error.data?.code === 'SCHEMA_OUT_OF_DATE';
export const outdatedMessage = (error) => (process.env.NODE_ENV !== 'production' && error?.data?.message) || 'This part of the app is being updated and is not available right now. Please check back shortly.';

// Failed: say so plainly and offer the way out - "Try again", and optionally somewhere else to go.
// A refusal (403) is not a failure to retry: the plan does not include the feature, or the person's role does not allow it. Retrying cannot change that, so say what the server
// said and, when it is the plan, point at the page where it can be changed.
export function ErrorState({ onRetry, message = 'This could not be loaded.', action, error }) {
  if (error && error.status === 403) {
    const notInPlan = error.data?.code === 'FEATURE_NOT_INCLUDED';
    return (
      <div data-state="denied">
        <p className="text-sm text-gray-500">{error.data?.message || "You don't have access to this."}{' '}{notInPlan && <Link href="/settings/billing" className="font-medium text-primary-600 hover:underline">See plans</Link>}</p>
        <Action action={action} />
      </div>
    );
  }
  if (isOutdated(error)) {
    return (
      <div data-state="outdated">
        <p className="text-sm text-gray-500">{outdatedMessage(error)}</p>
        <Action action={action} />
      </div>
    );
  }
  return (
    <div data-state="error">
      <p className="text-sm text-gray-500">{message}{' '}{onRetry && <button type="button" onClick={onRetry} className="font-medium text-primary-600 hover:underline">Try again</button>}</p>
      <Action action={action} />
    </div>
  );
}
