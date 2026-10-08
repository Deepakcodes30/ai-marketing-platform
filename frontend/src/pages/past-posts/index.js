import { useState } from 'react';
import { useSelector } from 'react-redux';
import {
  useGetExternalPostsQuery, useImportExternalPostsMutation, useSyncExternalPostsMutation, useDeleteExternalPostMutation,
} from '../../store/api/contentMemoryApi';
import AppLayout from '../../components/layout/AppLayout';
import TextArea from '../../components/common/TextArea';
import SelectField from '../../components/common/SelectField';
import Button from '../../components/common/Button';
import FormError from '../../components/common/FormError';
import Notice from '../../components/common/Notice';
import Spinner from '../../components/common/Spinner';
import { useAuthGuard } from '../../hooks/useAuthGuard';
import { useWorkspaceGuard } from '../../hooks/useWorkspaceGuard';

const PLATFORMS = ['instagram', 'facebook', 'linkedin', 'x', 'tiktok', 'youtube', 'email', 'blog', 'other'];

// Posts are separated by a blank line
const splitPosts = (raw) => raw.split(/\n\s*\n/).map((t) => t.trim()).filter((t) => t.length >= 5);

export default function PastPostsPage() {
  const { isLoading: authLoading } = useAuthGuard();
  const { isLoading: workspaceLoading } = useWorkspaceGuard();
  const organizationId = useSelector((state) => state.workspace.activeOrganizationId);

  const [raw, setRaw] = useState('');
  const [platform, setPlatform] = useState('instagram');
  const [notice, setNotice] = useState('');

  const { data, isLoading } = useGetExternalPostsQuery(organizationId, { skip: !organizationId });
  const [importPosts, { isLoading: importing, error: importError }] = useImportExternalPostsMutation();
  const [syncPosts, { isLoading: syncing, error: syncError }] = useSyncExternalPostsMutation();
  const [deletePost] = useDeleteExternalPostMutation();

  if (authLoading || workspaceLoading || isLoading) {
    return <div className="flex min-h-screen items-center justify-center bg-gray-50"><Spinner /></div>;
  }

  const posts = data?.posts || [];
  const parsed = splitPosts(raw);

  const handleImport = async (e) => {
    e.preventDefault();
    setNotice('');
    const res = await importPosts({ organizationId, posts: parsed.map((text) => ({ text, platform })) });
    if (res.data) {
      setNotice(`Added ${res.data.imported} post${res.data.imported === 1 ? '' : 's'}${res.data.skipped ? `, skipped ${res.data.skipped} already saved` : ''}.`);
      setRaw('');
    }
  };

  const handleSync = async () => {
    setNotice('');
    const res = await syncPosts({ organizationId });
    if (res.data) {
      const failed = res.data.accounts.filter((a) => !a.ok).length;
      setNotice(`Found ${res.data.added} new post${res.data.added === 1 ? '' : 's'} on your connected accounts${failed ? `; ${failed} account${failed === 1 ? '' : 's'} could not be read` : ''}.`);
    }
  };

  return (
    <AppLayout>
      <h1 className="font-display text-2xl font-bold text-ink-900">Past posts</h1>
      <p className="mt-1 text-base text-gray-500">
        Posts you published outside this app. They are never changed or reposted: new content is simply written to avoid repeating them.
      </p>

      <div className="mt-6 rounded-2xl bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-gray-500">Pull the latest posts from your connected Facebook and Instagram accounts.</p>
          <Button type="button" onClick={handleSync} isLoading={syncing}>Sync connected accounts</Button>
        </div>
        <div className="mt-2"><FormError message={syncError?.data?.message} /></div>

        <form onSubmit={handleImport} className="mt-6 flex flex-col gap-4 border-t border-gray-100 pt-6">
          <TextArea
            id="posts"
            label="Or paste posts (leave a blank line between posts)"
            rows={8}
            value={raw}
            onChange={(e) => setRaw(e.target.value)}
            placeholder={'Summer sale starts now. 20% off all bags.\n\nWe moved to a bigger workshop this week.'}
          />
          <div className="w-56">
            <SelectField id="platform" label="Where were they published?" options={PLATFORMS} value={platform} onChange={(e) => setPlatform(e.target.value)} />
          </div>
          <FormError message={importError?.data?.message} />
          <Notice message={notice} />
          <div><Button type="submit" disabled={!parsed.length} isLoading={importing}>{`Add ${parsed.length || ''} post${parsed.length === 1 ? '' : 's'}`.trim()}</Button></div>
        </form>
      </div>

      <div className="mt-6 flex flex-col gap-2">
        {posts.length === 0 && <p className="text-sm text-gray-400">Nothing here yet.</p>}
        {posts.map((p) => (
          <div key={p.id} className="flex items-start justify-between gap-3 rounded-xl bg-white p-4 shadow-sm">
            <div className="min-w-0">
              <p className="text-sm text-ink-900">{p.text}</p>
              <p className="mt-1 text-xs text-gray-400">
                {p.platform}{p.publishedAt ? ` · ${new Date(p.publishedAt).toLocaleDateString()}` : ''}{p.source === 'sync' ? ' · synced' : ''}
              </p>
            </div>
            <button type="button" onClick={() => deletePost({ organizationId, postId: p.id })} className="text-xs text-gray-400 hover:text-danger-600">Remove</button>
          </div>
        ))}
      </div>
    </AppLayout>
  );
}
