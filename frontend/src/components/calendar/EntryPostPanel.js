import { useState } from 'react';
import Link from 'next/link';
import { useCreateSocialPostFromCalendarMutation } from '../../store/api/socialPostApi';
import { useGetSocialAccountsQuery } from '../../store/api/socialAccountApi';
import { useGetOrganizationQuery } from '../../store/api/organizationApi';
import Button from '../common/Button';
import FormError from '../common/FormError';
import { postStateOf, accountsForEntry, needsPicture, draftCaption, checkMake, postLabel } from '../../utils/calendarPost';

// "Make a post from this entry" in the calendar entry's detail: turns the plan into a draft post on a connected account. The draft's words are the plan's own
// (hook, idea, call to action), not new writing; the person edits them in Posts, or writes a fresh one in Create content.
export default function EntryPostPanel({ entry, organizationId }) {
  const org = useGetOrganizationQuery(organizationId, { skip: !organizationId }).data?.organization;
  const canEdit = !org || String(org.role).toLowerCase() !== 'viewer'; // a viewer sees the state but is not offered the button
  const state = postStateOf(entry);
  const accountsQuery = useGetSocialAccountsQuery(organizationId, { skip: !organizationId || state !== 'open' });
  const [make, { isLoading }] = useCreateSocialPostFromCalendarMutation();
  const [accountId, setAccountId] = useState('');
  const [files, setFiles] = useState([]);
  const [error, setError] = useState('');
  const [made, setMade] = useState(false);

  if (state === 'batch') return <p className="rounded-lg bg-gray-50 p-3 text-sm text-gray-500" id="entry-post-batch">This entry came from a content batch. Schedule it from the batch, in <Link href="/content/library?type=batches" className="font-medium text-primary-600 hover:underline">Library &gt; Batches</Link>.</p>;
  if (state === 'posted' || made) {
    const post = (entry.posts || [])[0];
    return (
      <p className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800" id="entry-post-made">
        {post ? `This entry has a post (${postLabel(post).toLowerCase()}).` : 'Draft post made.'}{' '}
        <Link href="/content/library?type=posts" className="font-medium underline">Open it in Posts</Link> to edit or schedule it.
      </p>
    );
  }
  if (!canEdit) return null;

  const accounts = accountsForEntry(accountsQuery.data?.accounts || [], entry);
  const loaded = accountsQuery.isSuccess || accountsQuery.isError;
  const picture = needsPicture(entry);

  const submit = async () => {
    const problem = checkMake({ entry, accountId, files });
    if (problem) { setError(problem); return; }
    setError('');
    const res = await make({ organizationId, entryId: entry.id, socialAccountId: accountId, files });
    if (res.error) { setError(res.error.data?.message || 'Could not make the post. Please try again.'); return; }
    setMade(true);
  };

  return (
    <section className="rounded-xl border border-gray-200 p-3" aria-label="Make a post from this entry" id="entry-post">
      <p className="text-sm font-medium text-gray-700">Make a post from this entry</p>
      {!loaded ? <p className="mt-1 text-sm text-gray-400">Checking your connected accounts…</p> : accounts.length === 0 ? (
        <p className="mt-1 text-sm text-gray-500" id="entry-post-noaccount">Connect a {entry.platform} account to post this. <Link href="/settings/accounts" className="font-medium text-primary-600 hover:underline">Connect an account</Link></p>
      ) : (
        <div className="mt-2 flex flex-col gap-2">
          <p className="text-xs text-gray-400">The draft uses this entry&apos;s own text (hook, idea, call to action and hashtags). You can edit it in Posts before anything is published.</p>
          {draftCaption(entry).trim() === '' && <p className="text-xs text-amber-700">This entry has no text yet, so the draft will rely on the picture.</p>}
          <div className="flex w-64 flex-col gap-1.5">
            <label htmlFor="entry-post-account" className="text-sm font-medium text-gray-700">Post from</label>
            <select id="entry-post-account" value={accountId} onChange={(e) => setAccountId(e.target.value)}
              className="rounded-lg border border-gray-300 bg-white px-3.5 py-2.5 text-sm text-ink-900 shadow-sm outline-none transition focus:border-primary-500 focus:ring-2 focus:ring-primary-200">
              <option value="">Choose an account</option>
              {accounts.map((a) => <option key={a.id} value={String(a.id)}>{a.accountName || a.platform}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="entry-post-files" className="text-xs font-medium text-gray-400">{picture ? 'Picture (needed for Instagram)' : 'Picture or video (optional)'}</label>
            <input id="entry-post-files" type="file" multiple accept="image/*,video/*" className="mt-1 block text-sm"
              onChange={(e) => setFiles(Array.from(e.target.files || []))} />
          </div>
          <FormError message={error} />
          <div><Button type="button" onClick={submit} isLoading={isLoading} className="text-xs">Create draft post</Button></div>
        </div>
      )}
    </section>
  );
}
