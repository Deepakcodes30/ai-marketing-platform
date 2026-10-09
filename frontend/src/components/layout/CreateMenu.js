import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { Plus, ChevronDown } from 'lucide-react';
import { QUICK_CREATE } from '../../utils/quickCreate';

// One "Create" button with four doors. It sits in the app shell on Home, Content and Ads. Choosing an entry opens the page that already does that job.
export default function CreateMenu({ className = '', compact = false }) {
  const router = useRouter();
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
  return (
    <div ref={box} className={`relative ${className}`} data-quick-create>
      <button type="button" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)} className={`inline-flex items-center justify-center gap-1.5 rounded-lg bg-primary-500 text-sm font-medium text-white hover:bg-primary-600 ${compact ? 'px-3 py-1.5' : 'w-full px-3 py-2'}`}>
        <Plus size={15} />Create<ChevronDown size={14} className={open ? 'rotate-180' : ''} aria-hidden="true" />
      </button>
      {open && (
        <div role="menu" aria-label="Create" data-create-menu className={`absolute ${compact ? "right-0" : "left-0"} top-full z-30 mt-1 w-64 max-w-[85vw] rounded-xl border border-gray-100 bg-white py-1 shadow-lg`}>
          {QUICK_CREATE.map((q) => (
            <Link key={q.key} href={q.href} role="menuitem" data-create={q.key} className="block px-4 py-2 hover:bg-gray-50">
              <span className="block text-sm font-medium text-ink-900">{q.label}</span><span className="block text-xs text-gray-500">{q.hint}</span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
