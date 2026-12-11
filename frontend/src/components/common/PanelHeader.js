import Link from 'next/link';
import CreditCost from './CreditCost';

const BTN = 'inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-sm font-medium text-gray-700 shadow-sm transition hover:border-gray-300 hover:text-ink-900 disabled:opacity-50';

// The strip at the top of a panel that used to be a whole page: what it is for, and the buttons its old page header had. It is deliberately not a PageHeader - the page
// around the panel already has the title and the single primary action - so the old buttons keep working but never compete with it. `primary` and each `secondary`
// entry is { label, href } or { label, onClick, disabled, loading, cost } (`cost` = { action, units?, steps? } shows the credit price next to the button).
export default function PanelHeader({ title, description, primary, secondary = [] }) {
  const items = [primary, ...secondary].filter(Boolean);
  return (
    <div data-panel-header className="mb-4 flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0 flex-1">
        {title && <h2 className="font-display text-lg font-semibold text-ink-900">{title}</h2>}
        {description && <p data-panel-intro className="mt-0.5 text-sm text-gray-500">{description}</p>}
      </div>
      {items.length > 0 && (
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {items.map((a) => (a.href
            ? <Link key={a.label} href={a.href} data-panel-action className={BTN}>{a.label}</Link>
            : <span key={a.label} className="inline-flex items-center gap-2">{a.cost && <CreditCost {...a.cost} />}<button type="button" data-panel-action onClick={a.onClick} disabled={a.disabled || a.loading} className={BTN}>{a.loading ? (a.loadingLabel || 'Working…') : a.label}</button></span>))}
        </div>
      )}
    </div>
  );
}
