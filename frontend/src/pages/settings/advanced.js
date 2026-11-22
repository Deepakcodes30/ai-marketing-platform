import Link from 'next/link';
import SettingsPage from '../../components/settings/SettingsPage';
import { ADVANCED_GROUPS } from '../../constants/advancedTools';
import { locate } from '../../constants/navigation';

// A directory, not a workspace: the deeper pages, grouped, each opening where it already lives. Nothing here runs anything.
export default function AdvancedToolsPage() {
  return (
    <SettingsPage title="Advanced tools" intro="The detail behind the simple workflows. You never need these to run your marketing; they are here when you want to look closer.">
      <div className="flex flex-col gap-8">
        {ADVANCED_GROUPS.map((g) => (
          <section key={g.key} id={`advanced-${g.key}`} aria-label={g.title}>
            <h2 className="font-display text-base font-semibold text-ink-900">{g.title}</h2>
            <ul className="mt-2 divide-y divide-gray-100">
              {g.tools.map((t) => {
                const item = (locate(t.href) || {}).item;
                return (
                  <li key={t.href} data-tool={t.href}>
                    <Link href={t.href} className="flex items-baseline justify-between gap-4 py-2.5 hover:text-primary-700">
                      <span className="min-w-0"><span className="block text-sm font-medium text-ink-900">{t.label || (item ? item.label : t.href)}</span><span className="block text-xs text-gray-500">{t.does}</span></span>
                      <span aria-hidden className="shrink-0 text-xs text-primary-600">Open →</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
    </SettingsPage>
  );
}
