import Link from 'next/link';
import { useSelector } from 'react-redux';
import AnalyticsPage from '../../components/analytics/AnalyticsPage';
import Section from '../../components/home/Section';
import { useGetContentDnaQuery, useGetContentDnaPostsQuery } from '../../store/api/contentDnaApi';
import { contentSummary } from '../../utils/analytics';

// How the posts you published performed, read from Content DNA. The full evidence stays on the Content DNA page.
export default function AnalyticsContentPage() {
  const organizationId = useSelector((state) => state.workspace.activeOrganizationId);
  const skip = { skip: !organizationId };
  const dna = useGetContentDnaQuery(organizationId, skip);
  const posts = useGetContentDnaPostsQuery(organizationId, skip);
  const s = contentSummary(dna.data, posts.data && posts.data.posts);
  const empty = !dna.isLoading && !s.headline && !s.statement && s.measuredCount === 0 ? 'No published post has been measured yet. Posts you publish are read about two hours after they go out, and past posts can be imported on the Content DNA page.' : undefined;

  return (
    <AnalyticsPage title="Content performance" intro="How the posts you published performed." actions={<Link href="/content-dna" className="text-sm font-medium text-primary-600 hover:underline">Full Content DNA</Link>}>
      <div className="flex flex-col gap-8">
        <Section id="summary" title="Summary" state={dna} lines={3} empty={empty}>
          {s.headline && <p id="headline" className="text-sm text-ink-900">{s.headline}</p>}
          {s.statement && <p id="statement" className="mt-2 text-sm text-gray-600">{s.statement}</p>}
          {s.verdicts && s.verdicts.finalPosts > 0 && (
            <dl id="verdicts" className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[['Posts judged', s.verdicts.finalPosts], ['Better', s.verdicts.better], ['Similar', s.verdicts.similar], ['Worse', s.verdicts.worse]].map(([k, v]) => <div key={k} className="rounded-xl border border-gray-100 bg-white p-4"><dt className="text-xs uppercase tracking-wide text-gray-400">{k}</dt><dd className="mt-1 font-display text-xl font-semibold text-ink-900">{v}</dd></div>)}
            </dl>
          )}
        </Section>
        <Section id="top-posts" title="Your best posts" state={posts} lines={3} empty={s.top.length === 0 && !posts.isLoading ? 'No measured posts yet.' : undefined}>
          <ul className="flex flex-col gap-2">
            {s.top.map((p) => (
              <li key={p.id} data-post className="rounded-xl border border-gray-100 bg-white px-4 py-3">
                <p className="text-sm text-ink-900">{p.text}</p>
                <p className="mt-0.5 text-xs text-gray-500">{[p.platform, p.date, p.rate, p.saves !== null && p.saves !== undefined && `${p.saves} saves`, p.verdict].filter(Boolean).join(' · ')}</p>
              </li>
            ))}
          </ul>
        </Section>
        <p className="text-sm text-gray-500">What to do about it: <Link href="/insights" className="font-medium text-primary-600 hover:underline">AI Insights</Link> · <Link href="/content" className="font-medium text-primary-600 hover:underline">Your content</Link></p>
      </div>
    </AnalyticsPage>
  );
}
