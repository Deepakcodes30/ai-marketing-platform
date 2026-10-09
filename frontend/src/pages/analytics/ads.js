import Link from 'next/link';
import { useSelector } from 'react-redux';
import AnalyticsPage from '../../components/analytics/AnalyticsPage';
import Figures from '../../components/common/Figures';
import Section from '../../components/home/Section';
import { useGetMarketingDashboardQuery } from '../../store/api/marketingDashboardApi';
import { adsTiles, hasAnyNumber } from '../../utils/analytics';

function PlatformBlock({ id, label, query, manageHref }) {
  const tiles = adsTiles(query.data && query.data.dashboard);
  return (
    <Section id={id} title={label} link={{ href: manageHref, label: 'Manage' }} state={query} lines={4} empty={query.data && !hasAnyNumber(tiles) ? `No ${label} results yet. Connect an ad account and run a campaign to see them here.` : undefined}>
      <Figures items={tiles} className="grid-cols-2 sm:grid-cols-3" />
    </Section>
  );
}

// Meta and Google performance for the last 30 days, side by side, from the same figures the Marketing Dashboard shows. Running and managing campaigns is in Ads.
export default function AnalyticsAdsPage() {
  const organizationId = useSelector((state) => state.workspace.activeOrganizationId);
  const skip = { skip: !organizationId };
  const meta = useGetMarketingDashboardQuery({ organizationId, days: 30, platform: 'meta' }, skip);
  const google = useGetMarketingDashboardQuery({ organizationId, days: 30, platform: 'google' }, skip);
  return (
    <AnalyticsPage title="Ads performance" intro="Meta and Google for the last 30 days." secondary={[{ label: 'Go to Ads', href: '/ads' }]}>
      <div className="grid gap-8 lg:grid-cols-2">
        <PlatformBlock id="meta" label="Meta" query={meta} manageHref="/ads/campaigns?platform=meta" />
        <PlatformBlock id="google" label="Google" query={google} manageHref="/ads/campaigns?platform=google" />
      </div>
      <p className="mt-8 text-sm text-gray-500">What is working in your ads: <Link href="/ads/creative" className="font-medium text-primary-600 hover:underline">Ads → Creative</Link> · <Link href="/ads/insights" className="font-medium text-primary-600 hover:underline">Ads → Insights</Link></p>
    </AnalyticsPage>
  );
}
