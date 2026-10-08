import { FileText, Images, Video, Megaphone } from 'lucide-react';
import { CONTENT_TYPES } from '../../../utils/createContent';

const ICONS = { post: FileText, carousel: Images, video: Video, ad: Megaphone };

// "What do you want to create?" - four cards, nothing else.
export default function TypeStep({ onPick }) {
  return (
    <section aria-label="What do you want to create?">
      <h2 className="font-display text-lg font-semibold text-ink-900">What do you want to create?</h2>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        {CONTENT_TYPES.map((t) => {
          const Icon = ICONS[t.key];
          return (
            <button key={t.key} type="button" onClick={() => onPick(t.key)} data-type={t.key} className="flex items-start gap-3 rounded-2xl border border-gray-100 bg-white p-4 text-left shadow-sm transition hover:border-primary-200 hover:shadow">
              <span className="mt-0.5 rounded-lg bg-primary-50 p-2 text-primary-600"><Icon size={18} /></span>
              <span><span className="block font-display text-base font-semibold text-ink-900">{t.label}</span><span className="mt-0.5 block text-sm text-gray-500">{t.hint}</span></span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
