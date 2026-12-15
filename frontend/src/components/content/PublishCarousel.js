// "Post this carousel" (or video): pick the accounts, write or edit the caption, choose now or a time, press the button. Same idea as the Social Post form, but the picture is the finished
// carousel, so there is no file to upload. One request posts to every chosen account; the answer says what happened to each.
import { useState } from 'react';
import Link from 'next/link';
import { Check } from 'lucide-react';
import { useGetSocialAccountsQuery } from '../../store/api/socialAccountApi';
import { usePublishFromSourceMutation } from '../../store/api/socialPostApi';
import { publishTargets, defaultTargets, whenProblem, publishLabel, publishBody, summarizeResults, carouselFrames } from '../../utils/carouselPublish';

const NOUN = { carousel: 'carousel', video: 'video' };

const field = 'mt-1 block rounded-lg border border-gray-200 px-2.5 py-1.5 text-sm';

// `caption` + `onCaptionChange` let a screen that already shows the caption keep it in one place (`hideCaption` then leaves the box out here).
export default function PublishCarousel({ kind = 'carousel', video = null, carousel, organizationId, initialCaption = '', caption: controlled, onCaptionChange, hideCaption = false, hashtags = '', idPrefix = 'pc' }) {
  const noun = NOUN[kind] || 'carousel';
  const sourceId = kind === 'video' ? video?.id : carousel?.id;
  const frames = kind === 'video' ? (video?.videoUrl ? [video.videoUrl] : []) : carouselFrames(carousel);
  const { data } = useGetSocialAccountsQuery(organizationId, { skip: !organizationId });
  const targets = publishTargets(data?.accounts, frames.length);
  const [picked, setPicked] = useState(null); // null until the person touches the list: then the first account of each platform is used
  const chosen = (picked || defaultTargets(targets)).filter((id) => targets.some((t) => String(t.id) === id && !t.blocked));
  const [own, setOwn] = useState(initialCaption);
  const caption = controlled !== undefined ? controlled : own;
  const setCaption = onCaptionChange || setOwn;
  const [mode, setMode] = useState('now');
  const [when, setWhen] = useState('');
  const [publish, { isLoading, error }] = usePublishFromSourceMutation();
  const [outcome, setOutcome] = useState(null);

  const at = mode === 'later' ? when : '';
  const problem = mode === 'later' ? (when ? whenProblem(when) : 'Choose the date and time.') : '';
  const toggle = (id) => setPicked(chosen.includes(id) ? chosen.filter((x) => x !== id) : [...chosen, id]);
  const go = async () => {
    const res = await publish({ organizationId, body: publishBody({ sourceType: kind, sourceId, accountIds: chosen, caption: [caption, hashtags].filter((x) => x && x.trim()).join('\n\n'), when: at }) });
    if (res.data) setOutcome(res.data.results);
  };

  if (outcome) {
    const anyFailed = outcome.some((r) => r.outcome === 'failed');
    return (
      <div id={`${idPrefix}-result`} data-publish-result className="mt-3 rounded-xl bg-gray-50 p-4 text-sm">
        <p role="status" className="flex items-center gap-1.5 font-medium text-ink-900">{!anyFailed && <Check size={15} className="text-emerald-600" />}{summarizeResults(outcome)}</p>
        <ul className="mt-2 flex flex-col gap-1.5">
          {outcome.map((r) => (
            <li key={r.accountId} data-result-outcome={r.outcome} className="text-xs">
              <span className="font-medium capitalize text-ink-900">{r.accountName || r.platform}</span>{' '}
              {r.outcome === 'published' && <span className="text-emerald-700">is posted. <Link href="/content/published" className="font-medium underline">See it in Published</Link></span>}
              {r.outcome === 'scheduled' && <span className="text-emerald-700">is scheduled for {new Date(r.scheduledAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })} and goes out by itself. <Link href="/content/scheduled" className="font-medium underline">See it in Scheduled</Link></span>}
              {r.outcome === 'failed' && <span className="text-danger-600">{r.message}{r.kept && <> It is kept, so you can try again from <Link href="/content/drafts" className="font-medium underline">Drafts</Link>.</>}</span>}
            </li>
          ))}
        </ul>
        <button type="button" onClick={() => setOutcome(null)} className="mt-3 text-xs font-medium text-primary-600 hover:underline">Post it somewhere else</button>
      </div>
    );
  }

  return (
    <div id={`${idPrefix}-publish`} data-publish-panel={kind} {...(kind === 'carousel' ? { 'data-publish-carousel': true } : {})} className="mt-3 rounded-xl border border-gray-100 bg-gray-50 p-4">
      <p className="text-sm font-medium text-ink-900">Post this {noun}</p>
      <p className="mt-0.5 text-xs text-gray-500">{kind === 'video' ? 'One video, posted as a Reel on Instagram and as a video on Facebook.' : `${frames.length} slides, posted in this order.`} Pressing the button is the approval: it is posted right away, or goes out by itself at the time you choose.</p>

      {targets.length === 0 ? (
        <p data-no-account className="mt-3 text-xs text-gray-600">No connected Instagram or Facebook account. <Link href="/settings/accounts?view=social" className="font-medium text-primary-600 hover:underline">Connect one</Link> to post this {noun}.</p>
      ) : (
        <fieldset className="mt-3">
          <legend className="text-xs font-medium text-gray-500">Post to</legend>
          <div className="mt-1 flex flex-col gap-1.5">
            {targets.map((t) => (
              <label key={t.id} className={`flex items-center gap-2 text-sm ${t.blocked ? 'text-gray-400' : 'text-ink-900'}`}>
                <input type="checkbox" data-publish-account={t.id} disabled={!!t.blocked} checked={chosen.includes(String(t.id))} onChange={() => toggle(String(t.id))} />
                <span className="capitalize">{t.platform}</span> <span className="text-gray-500">{t.name}</span>
                {t.blocked && <span data-account-blocked className="text-xs text-amber-700">{t.blocked}</span>}
              </label>
            ))}
          </div>
        </fieldset>
      )}

      {!hideCaption && (
        <label className="mt-3 block text-xs font-medium text-gray-500">Caption
          <textarea aria-label="Caption" data-publish-caption value={caption} onChange={(e) => setCaption(e.target.value)} rows={4} maxLength={3000} className={`${field} w-full`} />
        </label>
      )}
      {hideCaption && <p data-caption-note className="mt-3 text-xs text-gray-500">Posted with the caption above{hashtags ? <>, then <span className="text-primary-600">{hashtags}</span></> : ''}.</p>}

      <fieldset className="mt-3">
        <legend className="text-xs font-medium text-gray-500">When</legend>
        <div className="mt-1 flex flex-wrap items-center gap-4 text-sm">
          <label className="flex items-center gap-1.5"><input type="radio" name={`${idPrefix}-when`} data-when="now" checked={mode === 'now'} onChange={() => setMode('now')} /> Now</label>
          <label className="flex items-center gap-1.5"><input type="radio" name={`${idPrefix}-when`} data-when="later" checked={mode === 'later'} onChange={() => setMode('later')} /> At a time</label>
          {mode === 'later' && <input aria-label="Schedule for" data-publish-when type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} className={field} />}
        </div>
        {problem && when && <p data-when-problem className="mt-1 text-xs text-danger-500">{problem}</p>}
      </fieldset>

      {error && <p role="alert" data-publish-error className="mt-2 text-xs text-danger-500">{error?.data?.message || 'That did not go through. Try again.'}</p>}
      <button type="button" data-publish-go disabled={isLoading || chosen.length === 0 || !!problem} onClick={go} className="mt-3 rounded-lg bg-primary-500 px-3.5 py-2 text-sm font-medium text-white hover:bg-primary-600 disabled:opacity-50">
        {isLoading ? (mode === 'later' ? 'Scheduling…' : 'Posting…') : chosen.length === 0 ? 'Choose an account' : publishLabel(chosen.length, at)}
      </button>
    </div>
  );
}
