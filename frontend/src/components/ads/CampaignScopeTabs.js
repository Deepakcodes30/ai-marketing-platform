import Link from 'next/link';
import { AD_PLATFORMS } from '../../utils/ads';

// The top row of Ads > Campaigns: Meta | Google | Optimization. Meta and Google each open their own set of views (Running, Manage, Plans, Drafts) about that
// platform only; Optimization is not about one platform, so it sits beside them. Every tab is a real address (kept in ?platform= and ?view=), so it can be linked
// to, refreshed and used with the back button. `scope` is 'meta', 'google' or the key of a general view ('optimization').
export default function CampaignScopeTabs({ scope, general = [], hrefForPlatform, hrefForGeneral }) {
  const tabs = [...AD_PLATFORMS.map((p) => ({ key: p.key, label: p.label, href: hrefForPlatform(p.key), note: `${p.label} campaigns` })), ...general.map((g) => ({ key: g.key, label: g.label, href: hrefForGeneral(g), note: g.note }))];
  return (
    <nav aria-label="Campaign scope" id="campaign-scope" className="mb-4 flex flex-wrap gap-1 border-b border-gray-200">
      {tabs.map((t) => (
        <Link key={t.key} href={t.href} scroll={false} title={t.note} aria-current={scope === t.key ? 'page' : undefined} data-scope={t.key}
          className={`-mb-px border-b-2 px-4 py-1.5 text-sm font-medium transition ${scope === t.key ? 'border-primary-500 text-ink-900' : 'border-transparent text-gray-600 hover:text-ink-900'}`}>{t.label}</Link>
      ))}
    </nav>
  );
}
