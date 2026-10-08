import Link from 'next/link';

// One block of the Home page. It owns its own loading, error and empty states, so a slow or failing request affects only its own block and the rest of
// Home stays usable. `state` is the RTK Query result: { isLoading, isError, refetch }.
export function Skeleton({ lines = 3 }) {
  return (
    <div className="animate-pulse space-y-2.5" role="status" aria-label="Loading">
      {Array.from({ length: lines }).map((_, i) => <div key={i} className={`h-3.5 rounded bg-gray-100 ${i === lines - 1 ? 'w-2/3' : 'w-full'}`} />)}
    </div>
  );
}

export default function Section({ title, link, state, empty, children, lines, id }) {
  const loading = state && state.isLoading;
  const failed = state && state.isError && !loading;
  return (
    <section aria-labelledby={id ? `${id}-title` : undefined} id={id}>
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <h2 id={id ? `${id}-title` : undefined} className="font-display text-base font-semibold text-ink-900">{title}</h2>
        {link && <Link href={link.href} className="shrink-0 text-xs font-medium text-primary-600 hover:underline">{link.label}</Link>}
      </div>
      {loading ? <Skeleton lines={lines} /> : failed ? (
        <p className="text-sm text-gray-500">
          This could not be loaded.{' '}
          {state.refetch && <button type="button" onClick={() => state.refetch()} className="font-medium text-primary-600 hover:underline">Try again</button>}
        </p>
      ) : empty ? <p className="text-sm text-gray-400">{empty}</p> : children}
    </section>
  );
}
