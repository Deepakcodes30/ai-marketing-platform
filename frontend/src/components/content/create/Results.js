import { useState } from 'react';
import Link from 'next/link';
import { Check } from 'lucide-react';
import { useBulkCreateCaptionsMutation } from '../../../store/api/captionApi';
import { useCreateSocialPostFromCaptionMutation } from '../../../store/api/socialPostApi';
import { accountsFor, captionToSave, resultLink } from '../../../utils/createContent';

const errText = (e) => e?.data?.message || (e ? 'That did not go through. Try again.' : '');

// One generated caption: choose where it goes (an account of the same platform), optionally when, and save it as a draft.
function CaptionOption({ caption, accounts, organizationId, meta }) {
  const matching = accountsFor(accounts, caption.platform);
  const [accountId, setAccountId] = useState(matching[0] ? String(matching[0].id) : '');
  const [when, setWhen] = useState('');
  const [saved, setSaved] = useState(null);
  const [saveCaption, { isLoading: saving, error: saveError }] = useBulkCreateCaptionsMutation();
  const [makePost, { isLoading: posting, error: postError }] = useCreateSocialPostFromCaptionMutation();
  const busy = saving || posting;

  const save = async () => {
    const res = await saveCaption({ organizationId, captions: [captionToSave(caption, meta)] });
    const id = res.data?.captions?.[0]?.id;
    if (!id) return;
    if (!accountId) { setSaved('library'); return; }
    const post = await makePost({ organizationId, captionId: id, socialAccountId: Number(accountId), scheduledAt: when ? new Date(when).toISOString() : undefined });
    if (post.data) setSaved(when ? 'scheduled' : 'draft');
  };

  return (
    <li className="rounded-xl border border-gray-100 bg-white p-4" data-platform={caption.platform}>
      <span className="rounded-full bg-primary-50 px-2 py-0.5 text-xs font-medium capitalize text-primary-600">{caption.platform}</span>
      <p className="mt-2 whitespace-pre-wrap text-sm text-gray-700">{caption.text}</p>
      {caption.hashtags?.length > 0 && <p className="mt-1 text-xs text-primary-600">{caption.hashtags.join(' ')}</p>}
      {saved ? (
        <p className="mt-3 flex items-center gap-1.5 text-sm text-emerald-700" role="status"><Check size={14} />
          {saved === 'library' ? 'Saved to your captions.' : saved === 'scheduled' ? 'Scheduled.' : 'Saved as a draft.'}{' '}
          {saved !== 'library' && <Link href={saved === 'scheduled' ? '/content/scheduled' : '/content/drafts'} className="font-medium underline">{saved === 'scheduled' ? 'See it in Scheduled' : 'Review it in Drafts'}</Link>}
        </p>
      ) : (
        <div className="mt-3 flex flex-wrap items-end gap-3">
          {matching.length > 0 ? (
            <>
              <label className="text-xs font-medium text-gray-500">Post to
                <select aria-label="Post to" value={accountId} onChange={(e) => setAccountId(e.target.value)} className="mt-1 block rounded-lg border border-gray-200 px-2.5 py-1.5 text-sm">{matching.map((a) => <option key={a.id} value={a.id}>{a.accountName || a.platform}</option>)}</select></label>
              <label className="text-xs font-medium text-gray-500">Schedule for (optional)
                <input aria-label="Schedule for" type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} className="mt-1 block rounded-lg border border-gray-200 px-2.5 py-1.5 text-sm" /></label>
            </>
          ) : <p className="text-xs text-gray-500">No connected {caption.platform} account. <Link href="/social-accounts" className="font-medium text-primary-600 hover:underline">Connect one</Link> to post this; you can still keep the caption.</p>}
          <button type="button" disabled={busy} onClick={save} className="rounded-lg bg-primary-500 px-3.5 py-2 text-sm font-medium text-white hover:bg-primary-600 disabled:opacity-50">{busy ? 'Saving…' : matching.length > 0 ? (when ? 'Schedule' : 'Save as draft') : 'Save caption'}</button>
        </div>
      )}
      {(saveError || postError) && <p role="alert" className="mt-2 text-xs text-danger-500">{errText(saveError || postError)}</p>}
    </li>
  );
}

export function CaptionResults({ captions, accounts, organizationId, meta, onAgain, onEdit }) {
  return (
    <section aria-label="Your posts">
      <h2 className="font-display text-lg font-semibold text-ink-900">Pick the ones you like</h2>
      <p className="mt-1 text-sm text-gray-500">Nothing is posted until you approve it.</p>
      {captions.length === 0 ? <p className="mt-4 text-sm text-gray-500">The AI did not return any captions. Try changing the brief.</p>
        : <ul className="mt-4 flex flex-col gap-3" id="results">{captions.map((c, i) => <CaptionOption key={`${i}-${c.platform}`} caption={c} accounts={accounts} organizationId={organizationId} meta={meta} />)}</ul>}
      <div className="mt-5 flex gap-4 text-sm"><button type="button" onClick={onEdit} className="font-medium text-primary-600 hover:underline">Change the brief</button><button type="button" onClick={onAgain} className="font-medium text-primary-600 hover:underline">Create something else</button></div>
    </section>
  );
}

// Carousels and videos are made by their existing generators and then live on their own pages.
export function MadeCard({ type, onAgain, onEdit }) {
  const link = resultLink(type);
  return (
    <section aria-label="Created" className="rounded-2xl bg-white p-6 shadow-sm">
      <p className="flex items-center gap-1.5 font-display text-lg font-semibold text-ink-900" role="status"><Check size={18} className="text-emerald-600" />{type === 'video' ? 'Your video is being made.' : 'Your carousel is ready.'}</p>
      <p className="mt-1 text-sm text-gray-500">{type === 'video' ? 'It can take a few minutes. It will appear in Videos when it is done.' : 'You can review and download it in Carousels.'}</p>
      <div className="mt-4 flex flex-wrap items-center gap-4">
        <Link href={link.href} className="rounded-lg bg-primary-500 px-4 py-2 text-sm font-medium text-white hover:bg-primary-600">{link.label}</Link>
        <button type="button" onClick={onEdit} className="text-sm font-medium text-primary-600 hover:underline">Change the brief</button>
        <button type="button" onClick={onAgain} className="text-sm font-medium text-primary-600 hover:underline">Create something else</button>
      </div>
    </section>
  );
}
