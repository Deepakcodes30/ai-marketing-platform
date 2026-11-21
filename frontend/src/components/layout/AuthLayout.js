import { PenSquare, BarChart3, Inbox } from 'lucide-react';
import BrandMark from './BrandMark';

// What the product does, in the terms a business owner uses. Shown beside the form on wide screens; small screens get the form alone.
const POINTS = [
  { icon: PenSquare, title: 'Posts and ads in your brand’s voice', text: 'Captions, carousels and ad copy written from your brand profile, not from a blank page.' },
  { icon: BarChart3, title: 'Advice based on your real results', text: 'Recommendations come from what your posts and campaigns actually did.' },
  { icon: Inbox, title: 'Every customer message in one place', text: 'Replies and leads from your channels, with complaints flagged first.' },
];

export default function AuthLayout({ title, subtitle, children }) {
  return (
    <div className="min-h-screen bg-gray-50 lg:flex">
      <aside className="hidden shrink-0 flex-col justify-between bg-ink-900 p-12 text-white lg:sticky lg:top-0 lg:flex lg:h-screen lg:w-[42%] lg:max-w-xl">
        <div className="flex items-center gap-2.5">
          <BrandMark size={36} />
          <span className="font-display text-lg font-semibold">AI Marketing Team</span>
        </div>
        <div>
          <h2 className="font-display text-3xl font-bold leading-tight">Know what to post, what to spend, and what’s working.</h2>
          <ul className="mt-10 flex flex-col gap-6">
            {POINTS.map((point) => {
              const Icon = point.icon;
              return (
                <li key={point.title} className="flex gap-4">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-ink-700 text-primary-300"><Icon size={18} aria-hidden="true" /></span>
                  <div>
                    <p className="text-sm font-semibold">{point.title}</p>
                    <p className="mt-1 text-sm leading-relaxed text-gray-300">{point.text}</p>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
        <span aria-hidden="true" />
      </aside>

      <main className="flex min-h-screen flex-1 items-center justify-center px-4 py-12">
        <div className="w-full max-w-md">
          <div className="mb-8">
            <div className="mb-6 flex items-center gap-2.5 lg:hidden">
              <BrandMark size={36} />
              <span className="font-display text-lg font-semibold text-ink-900">AI Marketing Team</span>
            </div>
            <h1 className="font-display text-2xl font-bold text-ink-900">{title}</h1>
            {subtitle && <p className="mt-1.5 text-sm text-gray-500">{subtitle}</p>}
          </div>
          <div className="rounded-2xl border border-gray-200 bg-white p-8 shadow-md">{children}</div>
        </div>
      </main>
    </div>
  );
}
