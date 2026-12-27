import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { MoreHorizontal } from 'lucide-react';
import CreditCost from './CreditCost';

const PRIMARY = 'inline-flex items-center gap-1.5 rounded-lg bg-primary-500 px-4 py-2 text-sm font-medium text-white shadow-sm ring-1 ring-inset ring-white/10 transition hover:bg-primary-600 active:bg-primary-700 disabled:cursor-not-allowed disabled:opacity-50';
const HERO_ACTION = 'inline-flex items-center gap-1.5 rounded-full bg-white px-5 py-2.5 text-sm font-semibold text-primary-700 shadow-md transition hover:bg-primary-50';
const ITEM = 'block w-full px-4 py-2 text-left text-sm text-gray-600 hover:bg-gray-50 hover:text-ink-900 disabled:opacity-50';

// The header every workspace page shares: the title, one line saying what the page is for, at most ONE primary action, and everything else in a "More actions"
// menu. A page that needs more than that is doing too much in its header. `primary` and each `secondary` entry is { label, href } or { label, onClick }.
// `primary.cost` / `secondary[].cost` ({ action, units?, steps? }) shows what the action will cost in credits, when this business is charged.
// `link` is an optional plain (outlined) button beside the primary action for a one-click jump to another page, such as connecting an account; it is not a second primary action.
export default function PageHeader({ title, description, primary, secondary = [], link, children, hero = false }) {
  const [open, setOpen] = useState(false);
  const box = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const down = (e) => { if (box.current && !box.current.contains(e.target)) setOpen(false); };
    const key = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', down); document.addEventListener('keydown', key);
    return () => { document.removeEventListener('mousedown', down); document.removeEventListener('keydown', key); };
  }, [open]);
  const Icon = primary && primary.icon;
  return (
    <header data-page-header className={hero ? 'mb-7 rounded-2xl bg-gradient-to-br from-primary-700 via-primary-500 to-sky-600 p-6 md:p-8' : 'mb-7'}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className={`font-display text-2xl font-bold ${hero ? 'text-white' : 'text-ink-900'}`}>{title}</h1>
          {description && <p data-page-description className={`mt-1.5 text-sm ${hero ? 'text-white' : 'text-gray-500'}`}>{description}</p>}
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {link && <Link href={link.href} data-header-link className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-4 py-2 text-sm font-medium text-ink-900 transition hover:border-primary-300 hover:text-primary-700">{link.icon && <link.icon size={15} />}{link.label}</Link>}
          {primary && primary.cost && <CreditCost {...primary.cost} />}
          {primary && (primary.href
            ? <Link href={primary.href} data-primary-action className={hero ? HERO_ACTION : PRIMARY}>{Icon && <Icon size={15} />}{primary.label}</Link>
            : <button type="button" data-primary-action onClick={primary.onClick} disabled={primary.disabled || primary.loading} className={PRIMARY}>{Icon && <Icon size={15} />}{primary.loading ? (primary.loadingLabel || `${primary.label}…`) : primary.label}</button>)}
          {secondary.length > 0 && (
            <div ref={box} className="relative">
              <button type="button" aria-label="More actions" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="rounded-lg p-2 text-gray-500 transition hover:bg-gray-100 hover:text-ink-900"><MoreHorizontal size={16} /></button>
              {open && (
                <div role="menu" data-page-menu className="absolute right-0 top-full z-20 mt-1 w-72 rounded-xl border border-gray-200 bg-white py-1 shadow-lg">
                  {secondary.map((s) => (s.href
                    ? <Link key={s.label} href={s.href} role="menuitem" className={ITEM}>{s.label}</Link>
                    : <button key={s.label} type="button" role="menuitem" disabled={s.disabled} onClick={() => { setOpen(false); s.onClick(); }} className={ITEM}>{s.label}{s.cost && <CreditCost {...s.cost} className="ml-2" />}</button>))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
      {children}
    </header>
  );
}
