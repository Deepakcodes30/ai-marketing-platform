import { useState, useEffect } from 'react';
import { ChevronDown } from 'lucide-react';
import { changedLabel } from '../../utils/disclosure';

// The one "Advanced settings" / "More options" control. Closed by default, so the form shows only what most people need. Everything inside stays in the form's
// own state, so closing it never loses a value, and `changed` tells the person (while it is closed) that something in there is not at its default.
// `forceOpen` opens it when something inside needs attention, such as a validation message about a field in here.
export default function Advanced({ id = 'advanced', label = 'Advanced settings', changed = 0, forceOpen = false, children, className = 'mt-5' }) {
  const [open, setOpen] = useState(false);
  useEffect(() => { if (forceOpen) setOpen(true); }, [forceOpen]);
  const hint = changedLabel(changed);
  return (
    <div className={className} data-disclosure={id}>
      <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen((v) => !v)} className="inline-flex items-center gap-1 text-sm font-medium text-primary-600 hover:underline">
        {label}
        {!open && hint && <span data-changed className="ml-1 rounded-full bg-primary-50 px-2 py-0.5 text-[11px] font-medium text-primary-700 no-underline">{hint}</span>}
        <ChevronDown size={14} className={open ? 'rotate-180' : ''} aria-hidden="true" />
      </button>
      {open && <div id={id}>{children}</div>}
    </div>
  );
}
