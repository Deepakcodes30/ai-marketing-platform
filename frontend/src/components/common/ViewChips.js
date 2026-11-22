import Link from 'next/link';

// The small row of choices at the top of a page that holds several views of one thing. Each choice is a real address, so it can be linked to, refreshed and
// used with the back button. `hrefFor(item)` gives the address; `current` is the key that is open.
export default function ViewChips({ label, items, current, hrefFor, id }) {
  return (
    <nav aria-label={label} id={id} className="mb-6 flex flex-wrap gap-1.5">
      {items.map((k) => (
        <Link key={k.key} href={hrefFor(k)} scroll={false} title={k.note} aria-current={k.key === current ? 'page' : undefined}
          className={`rounded-lg px-3 py-1.5 text-sm transition ${k.key === current ? 'bg-primary-50 font-medium text-primary-700' : 'text-gray-600 hover:bg-gray-50 hover:text-ink-900'}`}>{k.label}</Link>
      ))}
    </nav>
  );
}
