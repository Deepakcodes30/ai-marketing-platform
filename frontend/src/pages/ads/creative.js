import Link from 'next/link';
import { useSelector } from 'react-redux';
import AdsPage from '../../components/ads/AdsPage';
import PlatformSwitch, { usePlatform } from '../../components/ads/PlatformSwitch';
import Section from '../../components/home/Section';
import { useGetHomeSummaryQuery } from '../../store/api/homeDashboardApi';
import { creativeCards, platformLabel } from '../../utils/ads';

// What the AI has learned about your ads' creative, per platform. The analysis tools keep their own pages; this is the way in, with a line on what is waiting.
export default function AdsCreativePage() {
  const platform = usePlatform();
  const organizationId = useSelector((state) => state.workspace.activeOrganizationId);
  const home = useGetHomeSummaryQuery(organizationId, { skip: !organizationId });
  const cards = creativeCards(platform, home.data?.summary?.needsAttention);
  return (
    <AdsPage title="Creative" intro="Which ads work, why, and what to make next." platform={platform} switcher={<PlatformSwitch />}>
      <div className="max-w-4xl">
        <Section id="creative-tools" title={`${platformLabel(platform)} creative`} state={{ isLoading: home.isLoading, isError: false }} lines={3}>
          <ul className="grid gap-3 sm:grid-cols-2">
            {cards.map((c) => (
              <li key={c.key} data-card={c.key}>
                <Link href={c.href} className="block h-full rounded-2xl bg-white p-5 shadow-sm transition hover:shadow">
                  <p className="font-display text-base font-semibold text-ink-900">{c.title}</p>
                  <p className="mt-1 text-sm text-gray-500">{c.body}</p>
                  {c.note && <p className="mt-3 inline-block rounded-full bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-700">{c.note}</p>}
                </Link>
              </li>
            ))}
          </ul>
        </Section>
        <p className="mt-6 text-sm text-gray-500">Making a new ad image? Open <Link href="/creatives" className="font-medium text-primary-600 hover:underline">Creative Studio</Link>.</p>
      </div>
    </AdsPage>
  );
}
