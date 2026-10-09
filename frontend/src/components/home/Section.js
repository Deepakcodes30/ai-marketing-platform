import Link from 'next/link';
import { Skeleton, EmptyState, ErrorState } from '../common/states';

export { Skeleton };

// One block of a page. It owns its own loading, error and empty states (the shared ones in common/states), so a slow or failing request affects only its own
// block and the rest of the page stays usable. `state` is the RTK Query result: { isLoading, isError, refetch }. `emptyAction` is the next step for an empty block.
export default function Section({ title, link, state, empty, emptyAction, children, lines, id }) {
  const loading = state && state.isLoading;
  const failed = state && state.isError && !loading;
  return (
    <section aria-labelledby={id ? `${id}-title` : undefined} id={id}>
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <h2 id={id ? `${id}-title` : undefined} className="font-display text-base font-semibold text-ink-900">{title}</h2>
        {link && <Link href={link.href} className="shrink-0 text-xs font-medium text-primary-600 hover:underline">{link.label}</Link>}
      </div>
      {loading ? <Skeleton lines={lines} /> : failed ? <ErrorState onRetry={state.refetch ? () => state.refetch() : undefined} /> : empty ? <EmptyState action={emptyAction}>{empty}</EmptyState> : children}
    </section>
  );
}
