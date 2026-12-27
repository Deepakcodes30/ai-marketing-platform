import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { Bell } from 'lucide-react';
import useNeedsAttention from '../../hooks/useNeedsAttention';
import { isOutdated, outdatedMessage } from '../common/states';

// The compact indicator for "Needs your attention", in the app shell on every page. It shows how many things are waiting and opens the same list Home shows. There
// is no notifications page: each row goes to the page where the thing is dealt with.
export default function AttentionBell({ organizationId, className = '', panelClassName = 'md:left-0 md:w-80' }) {
  const router = useRouter();
  const { items, count, headline, state, isLoading, isError, refetch } = useNeedsAttention(organizationId, { polling: 60000 });
  const [open, setOpen] = useState(false);
  const box = useRef(null);
  useEffect(() => { setOpen(false); }, [router.asPath]);
  useEffect(() => {
    if (!open) return undefined;
    const down = (e) => { if (box.current && !box.current.contains(e.target)) setOpen(false); };
    const key = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', down); document.addEventListener('keydown', key);
    return () => { document.removeEventListener('mousedown', down); document.removeEventListener('keydown', key); };
  }, [open]);
  const label = isError ? 'Needs attention (could not be loaded)' : count > 0 ? `Needs attention: ${count}` : 'Needs attention: nothing waiting';
  return (
    <div ref={box} className={`relative ${className}`} data-attention>
      <button type="button" aria-label={label} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="relative rounded-lg p-2 text-gray-500 transition hover:bg-primary-50 hover:text-ink-900">
        <Bell size={18} />
        {count > 0 && <span data-attention-count className="absolute -right-0.5 -top-0.5 min-w-[16px] rounded-full bg-danger-500 px-1 text-center text-[10px] font-semibold leading-4 text-white">{count > 9 ? '9+' : count}</span>}
      </button>
      {open && (
        <div role="dialog" aria-label="Needs your attention" data-attention-panel className={`fixed inset-x-4 top-14 z-30 max-h-[calc(100vh-5rem)] overflow-y-auto rounded-xl border border-gray-200 bg-white p-3 shadow-lg md:absolute md:inset-x-auto md:top-full md:mt-1 ${panelClassName}`}>
          <p className="px-1 text-sm font-medium text-ink-900">{isLoading ? 'Checking…' : isError ? (isOutdated(state.error) ? outdatedMessage(state.error) : 'This could not be loaded.') : headline}</p>
          {isError && !isOutdated(state.error) && <button type="button" onClick={() => refetch()} className="mt-1 px-1 text-sm font-medium text-primary-600 hover:underline">Try again</button>}
          {items.length > 0 && (
            <ul className="mt-2 max-h-80 divide-y divide-gray-100 overflow-y-auto">
              {items.map((item) => (
                <li key={item.key}>
                  <Link href={item.href} data-attention-item={item.key} className="flex items-center justify-between gap-3 px-1 py-2 text-sm text-ink-900 hover:text-primary-700">
                    <span>{item.label}</span>
                    {item.kind === 'count' ? <span className="shrink-0 text-xs font-semibold text-amber-600">{item.count}</span> : <span className="shrink-0 text-xs font-medium text-primary-600">{item.cta} →</span>}
                  </Link>
                </li>
              ))}
            </ul>
          )}
          <Link href="/dashboard#needs-attention" className="mt-2 block px-1 text-xs font-medium text-primary-600 hover:underline">Open Home</Link>
        </div>
      )}
    </div>
  );
}
