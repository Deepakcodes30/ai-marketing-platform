import Link from 'next/link';
import { useGetMarketingDashboardQuery } from '../../store/api/marketingDashboardApi';
import { useGetContentDnaQuery } from '../../store/api/contentDnaApi';
import { kpiTiles } from '../../utils/home';
import { Skeleton } from './Section';
import { BarChart3, MousePointerClick, Users, TrendingUp } from 'lucide-react';

const LOOKS = [
  [BarChart3, 'bg-primary-500'], [MousePointerClick, 'bg-teal-600'], [Users, 'bg-orange-500'], [TrendingUp, 'bg-blue-600'],
];

// Four numbers, not twenty. Four cards; each number opens the page that explains it.
export default function KpiStrip({ organizationId }) {
  const skip = { skip: !organizationId };
  const dash = useGetMarketingDashboardQuery({ organizationId, days: 30 }, skip);
  const dna = useGetContentDnaQuery(organizationId, skip);
  const loading = dash.isLoading || dna.isLoading;
  // each half degrades on its own: a failed Content DNA read leaves the three ad and audience numbers in place
  const tiles = kpiTiles(dash.currentData?.dashboard, dna.currentData);
  return (
    <section aria-label="Marketing overview">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {tiles.map((t, i) => {
          const Icon = LOOKS[i % LOOKS.length][0];
          const color = LOOKS[i % LOOKS.length][1];
          return (
          <Link key={t.key} href={t.href} className="block rounded-2xl border border-primary-100 bg-white p-4 shadow-sm transition hover:border-primary-300 hover:shadow-md">
            <span className={`mb-3 inline-flex rounded-xl p-2.5 text-white ${color}`}><Icon size={18} aria-hidden="true" /></span>
            <p className="text-sm font-medium text-gray-500">{t.label}</p>
            {loading ? <div className="mt-3"><Skeleton lines={2} /></div> : t.value ? (
              <>
                <p className="tabular mt-2 font-display text-xl font-bold leading-snug text-ink-900">{t.value}</p>
                {t.detail && <p className="mt-1.5 text-xs leading-relaxed text-gray-500">{t.detail}</p>}
              </>
            ) : <p className="mt-2 text-sm text-gray-400">{t.empty}</p>}
          </Link>
          );
        })}
      </div>
    </section>
  );
}
