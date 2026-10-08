import Link from 'next/link';
import { useGetMarketingDashboardQuery } from '../../store/api/marketingDashboardApi';
import { useGetContentDnaQuery } from '../../store/api/contentDnaApi';
import { kpiTiles } from '../../utils/home';
import { Skeleton } from './Section';

// Four numbers, not twenty. One bordered strip with dividers instead of four cards; each number opens the page that explains it.
export default function KpiStrip({ organizationId }) {
  const skip = { skip: !organizationId };
  const dash = useGetMarketingDashboardQuery({ organizationId, days: 30 }, skip);
  const dna = useGetContentDnaQuery(organizationId, skip);
  const loading = dash.isLoading || dna.isLoading;
  // each half degrades on its own: a failed Content DNA read leaves the three ad and audience numbers in place
  const tiles = kpiTiles(dash.data?.dashboard, dna.data);
  return (
    <section aria-label="Marketing overview">
      <div className="grid grid-cols-2 divide-x divide-y divide-gray-100 overflow-hidden rounded-xl border border-gray-100 bg-white lg:grid-cols-4 lg:divide-y-0">
        {tiles.map((t) => (
          <Link key={t.key} href={t.href} className="block p-4 transition hover:bg-gray-50">
            <p className="text-xs font-medium uppercase tracking-wide text-gray-400">{t.label}</p>
            {loading ? <div className="mt-2"><Skeleton lines={2} /></div> : t.value ? (
              <>
                <p className="mt-1 text-lg font-semibold leading-snug text-ink-900">{t.value}</p>
                {t.detail && <p className="mt-0.5 text-xs text-gray-500">{t.detail}</p>}
              </>
            ) : <p className="mt-1 text-sm text-gray-400">{t.empty}</p>}
          </Link>
        ))}
      </div>
    </section>
  );
}
