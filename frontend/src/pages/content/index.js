import Link from 'next/link';
import { useSelector } from 'react-redux';
import { Plus } from 'lucide-react';
import AppLayout from '../../components/layout/AppLayout';
import Spinner from '../../components/common/Spinner';
import Section from '../../components/home/Section';
import PostList from '../../components/content/PostList';
import { useAuthGuard } from '../../hooks/useAuthGuard';
import { useWorkspaceGuard } from '../../hooks/useWorkspaceGuard';
import { useGetSocialPostsQuery } from '../../store/api/socialPostApi';
import { useGetCalendarEntriesQuery } from '../../store/api/calendarEntryApi';
import { useGetContentBatchesQuery } from '../../store/api/contentBatchApi';
import { groupPosts, overviewCounts, thisWeek, recentBatches, batchLine, snippet } from '../../utils/content';

const dayLabel = (ymd) => new Date(`${ymd}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });

// The Content workspace's front page: what is waiting, what is coming up, and one clear way to make more. Every block reads data the other content pages already use.
export default function ContentOverviewPage() {
  const { isLoading: authLoading } = useAuthGuard();
  const { isLoading: workspaceLoading } = useWorkspaceGuard();
  const organizationId = useSelector((state) => state.workspace.activeOrganizationId);
  const skip = { skip: !organizationId };
  const posts = useGetSocialPostsQuery(organizationId, skip);
  const entries = useGetCalendarEntriesQuery(organizationId, skip);
  const batches = useGetContentBatchesQuery(organizationId, skip);
  if (authLoading || workspaceLoading) return <div className="flex min-h-screen items-center justify-center bg-gray-50"><Spinner /></div>;

  const g = groupPosts(posts.data?.posts);
  const review = g.drafts.filter((p) => p.status === 'failed' || p.approvalStatus === 'pending').slice(0, 3);
  const week = thisWeek(entries.data?.entries);
  const recent = recentBatches(batches.data?.batches);

  return (
    <AppLayout>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-ink-900">Content</h1>
          <p className="mt-1 text-sm text-gray-500">Plan it, create it, approve it, and see what went out.</p>
        </div>
        <Link href="/content-batches" className="inline-flex items-center gap-1.5 rounded-lg bg-primary-500 px-4 py-2 text-sm font-medium text-white hover:bg-primary-600"><Plus size={15} />Create content</Link>
      </div>

      <section aria-label="Content overview" className="mt-6 grid grid-cols-2 divide-x divide-gray-100 overflow-hidden rounded-2xl border border-gray-100 bg-white md:grid-cols-4">
        {overviewCounts(g).map((c) => (
          <Link key={c.key} href={c.href} className="px-4 py-3.5 hover:bg-gray-50">
            <p className="text-xs uppercase tracking-wide text-gray-400">{c.label}</p>
            <p className="mt-1 font-display text-2xl font-semibold text-ink-900">{posts.isLoading ? '–' : posts.isError ? '–' : c.value}</p>
          </Link>
        ))}
      </section>

      <div className="mt-8 grid gap-8 lg:grid-cols-3">
        <div className="flex flex-col gap-8 lg:col-span-2">
          <Section id="needs-review" title="Needs your review" link={{ href: '/content/drafts', label: 'All drafts' }} state={posts} lines={3} empty={review.length === 0 ? 'Nothing is waiting on you.' : undefined}>
            <PostList posts={review} organizationId={organizationId} />
          </Section>
          <Section id="coming-up" title="Coming up" link={{ href: '/content/scheduled', label: 'All scheduled' }} state={posts} lines={3} empty={g.scheduled.length === 0 ? 'No posts are scheduled yet.' : undefined}>
            <PostList posts={g.scheduled.slice(0, 3)} organizationId={organizationId} actions={false} />
          </Section>
          <Section id="recently-published" title="Recently published" link={{ href: '/content/published', label: 'All published' }} state={posts} lines={3} empty={g.published.length === 0 ? 'Nothing has been published from here yet.' : undefined}>
            <PostList posts={g.published.slice(0, 3)} organizationId={organizationId} actions={false} />
          </Section>
        </div>
        <div className="flex flex-col gap-8">
          <Section id="this-week" title="This week on the calendar" link={{ href: '/content-calendar', label: 'Open calendar' }} state={entries} lines={3} empty={week.length === 0 ? 'Nothing is planned for the next 7 days.' : undefined}>
            <ul className="flex flex-col gap-1.5">
              {week.slice(0, 6).map((e) => (
                <li key={e.id} className="rounded-lg border border-gray-100 bg-white px-3 py-2 text-sm">
                  <span className="text-xs text-gray-400">{dayLabel(e.scheduledDate)} · {e.platform}</span>
                  <p className="text-ink-900">{snippet(e.topic || e.hook || e.contentConcept, 80) || 'Untitled'}</p>
                </li>
              ))}
            </ul>
          </Section>
          <Section id="batches" title="Recent batches" link={{ href: '/content-batches', label: 'Open Create' }} state={batches} lines={2} empty={recent.length === 0 ? 'No batches yet. Create content to make your first.' : undefined}>
            <ul className="flex flex-col gap-1.5">
              {recent.map((b) => (
                <li key={b.id}><Link href="/content-batches" className="block rounded-lg border border-gray-100 bg-white px-3 py-2 text-sm text-ink-900 hover:border-primary-200">{batchLine(b)}</Link></li>
              ))}
            </ul>
          </Section>
        </div>
      </div>
    </AppLayout>
  );
}
