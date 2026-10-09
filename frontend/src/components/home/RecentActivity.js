import Link from 'next/link';
import { useGetSocialPostsQuery } from '../../store/api/socialPostApi';
import Section from './Section';
import { recentPublished } from '../../utils/home';

// What went out lately: the latest posts that were really published, from the posts the app already lists. Nothing else is called "activity" until it is recorded.
export default function RecentActivity({ organizationId }) {
  const state = useGetSocialPostsQuery(organizationId, { skip: !organizationId });
  const posts = recentPublished(state.currentData && state.currentData.posts);
  return (
    <Section id="recent-activity" title="Recent activity" link={{ href: '/content/published', label: 'All published' }} state={state} lines={3} empty={posts.length === 0 && !state.isLoading ? 'Nothing has been published yet.' : undefined}>
      <ul className="divide-y divide-gray-100">
        {posts.map((p) => (
          <li key={p.id} data-activity={p.id} className="py-2.5 text-sm first:pt-0">
            <Link href="/content/published" className="block hover:text-primary-700">
              <span className="font-medium text-ink-900">Published to {p.where}</span> <span className="text-gray-400">· {p.when}</span>
              {p.caption && <span className="mt-0.5 block truncate text-gray-500">{p.caption}</span>}
            </Link>
          </li>
        ))}
      </ul>
    </Section>
  );
}
