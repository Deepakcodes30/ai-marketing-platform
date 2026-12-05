import { useEffect } from 'react';
import { X } from 'lucide-react';

const SIZE_CLASSES = { lg: 'max-w-lg', xl: 'max-w-3xl' };

export default function Modal({ isOpen, onClose, title, children, size = 'lg' }) {
  useEffect(() => {
    if (!isOpen) return undefined;
    const handleKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  // The panel is never taller than the screen: the header (title and close button) stays put and the BODY scrolls, so on a phone, in landscape, or with the keyboard open
  // the last field and the submit button can always be reached. (`max-h-full` is relative to this fixed full-screen box, so it follows the real visible height on phones,
  // where 100vh is taller than what can be seen.) `overscroll-contain` keeps a scroll inside the form from dragging the page behind it.
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4">
      <div className="absolute inset-0 bg-ink-900/40 backdrop-blur-sm" onClick={onClose} />
      <div data-modal-panel className={`relative flex max-h-full w-full ${SIZE_CLASSES[size] || SIZE_CLASSES.lg} flex-col rounded-2xl bg-white shadow-xl`}>
        <div className="flex shrink-0 items-center justify-between gap-3 px-4 pb-3 pt-4 sm:px-6 sm:pb-4 sm:pt-6">
          <h2 className="min-w-0 break-words font-display text-lg font-semibold text-ink-900">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            className="shrink-0 rounded-full p-1.5 text-gray-400 transition hover:bg-gray-100 hover:text-gray-700"
            aria-label="Close"
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>
        <div data-modal-body className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-4 sm:px-6 sm:pb-6">
          {children}
        </div>
      </div>
    </div>
  );
}
