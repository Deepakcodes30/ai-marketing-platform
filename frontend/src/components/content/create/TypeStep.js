import { FileText, Images, Video, Megaphone, ArrowRight } from 'lucide-react';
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
            <button key={t.key} type="button" onClick={() => onPick(t.key)} data-type={t.key} className="group flex items-start gap-4 rounded-2xl border border-gray-200 bg-white p-5 text-left shadow-sm transition hover:-translate-y-0.5 hover:border-primary-300 hover:shadow-md">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary-50 text-primary-600 transition group-hover:bg-primary-500 group-hover:text-white"><Icon size={20} /></span>
              <span className="min-w-0 flex-1"><span className="block font-display text-base font-semibold text-ink-900">{t.label}</span><span className="mt-1 block text-sm leading-relaxed text-gray-500">{t.hint}</span></span>
              <ArrowRight size={16} className="mt-1 shrink-0 text-gray-300 transition group-hover:translate-x-0.5 group-hover:text-primary-500" aria-hidden="true" />
            </button>
          );
        })}
      </div>
    </section>
  );
}
