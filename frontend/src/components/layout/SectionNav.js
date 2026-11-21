import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { ChevronDown } from 'lucide-react';
import { subNavFor } from '../../constants/navigation';

// The second level of navigation: the pages inside the section the person is in. It is how every page that no longer has its own sidebar row stays one click away.
// Rendered by AppLayout above the page; a page does not need to know about it. A section with a single page (Inbox) shows nothing.
export default function SectionNav() {
  const router = useRouter();
  const nav = subNavFor(router.pathname);
  const [open, setOpen] = useState(false);
  const boxRef = useRef(null);
  const tabsRef = useRef(null);

  // On a narrow screen the tabs scroll sideways: bring the current one into view so the person can see where they are.
  useEffect(() => {
    const box = tabsRef.current;
    const current = box && box.querySelector('[aria-current="page"]');
    if (current && current.scrollIntoView) current.scrollIntoView({ inline: 'center', block: 'nearest' });
  }, [router.asPath]);

  // closes when the person goes somewhere, clicks elsewhere, or presses Escape
  useEffect(() => { setOpen(false); }, [router.asPath]);
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => { if (boxRef.current && !boxRef.current.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);

  if (!nav) return null;
  const tabClass = (active) => `whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium transition ${active ? 'border-primary-500 text-primary-700' : 'border-transparent text-gray-500 hover:text-ink-900'}`;

  return (
    <nav aria-label={`${nav.section.label} pages`} className="mb-6 flex items-center gap-1 border-b border-gray-200">
      <div ref={tabsRef} className="flex min-w-0 flex-1 gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden max-md:[mask-image:linear-gradient(to_right,#000_calc(100%-28px),transparent)]">
        {nav.tabs.map((item) => {
          const active = item.href === nav.current.href;
          return <Link key={item.href} href={item.href} aria-current={active ? 'page' : undefined} className={tabClass(active)}>{item.label}</Link>;
        })}
      </div>
      {nav.more.length > 0 && (
        <div ref={boxRef} className="relative shrink-0">
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            aria-haspopup="menu"
            className={`flex items-center gap-1 border-b-2 border-transparent px-3 py-2 text-sm font-medium text-gray-500 transition hover:text-ink-900`}
          >
            More
            <ChevronDown size={14} className={`transition-transform ${open ? 'rotate-180' : ''}`} />
          </button>
          {open && (
            <div role="menu" className="absolute right-0 top-full z-20 mt-1 max-h-80 w-64 overflow-y-auto rounded-xl border border-gray-200 bg-white py-1 shadow-lg">
              {nav.more.map((item) => (
                <Link key={item.href} href={item.href} role="menuitem" className="block px-4 py-2 text-sm text-gray-600 hover:bg-gray-50 hover:text-ink-900">{item.label}</Link>
              ))}
            </div>
          )}
        </div>
      )}
    </nav>
  );
}
