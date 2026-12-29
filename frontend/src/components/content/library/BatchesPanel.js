// Moved here from its own page (/content-batches): the batches panel of Content > Library. The page body is unchanged apart from the page frame, so nothing it did is lost.
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useSelector } from 'react-redux';
import { useRouter } from 'next/router';
import { Sparkles, RefreshCw, Music, Image as ImageIcon, Check } from 'lucide-react';
import {
  useGenerateContentBatchMutation,
  useRetryBatchItemMutation,
  useGetContentBatchesQuery,
  useGetContentBatchQuery,
  useRegenerateBatchItemHookMutation,
  useRegenerateBatchItemCaptionsMutation,
  useRegenerateBatchItemCreativeMutation,
  useRegenerateBatchItemVideoMutation,
  useRegenerateBatchItemCarouselMutation,
  useSwitchBatchItemContentTypeMutation,
  useRegenerateBatchItemAudioMutation,
  useApproveBatchItemMutation,
  usePauseContentBatchMutation,
  useResumeContentBatchMutation,
  useDeleteContentBatchMutation,
  useAutoScheduleContentBatchMutation,
} from '../../../store/api/contentBatchApi';
import { useGetSocialAccountsQuery } from '../../../store/api/socialAccountApi';
import { useUpdateCaptionMutation } from '../../../store/api/captionApi';
import { useGetReelSpendSummaryQuery } from '../../../store/api/videoApi';
import { useGetProductsQuery } from '../../../store/api/productApi';
import Button from '../../common/Button';
import Notice from '../../common/Notice';
import FormError from '../../common/FormError';
import Spinner from '../../common/Spinner';
import CreditCost, { useCostLookup } from '../../common/CreditCost';
import useBatchPolling from '../../../hooks/useBatchPolling';
import { isBatchActive, isBatchBusy, isBatchPaused, batchActions, progressLine, progressOf, batchStatusLabel, itemState, canRetry, waitingForVideo, defaultAccounts, platformsWithoutAccount, schedulableCount, isSchedulable, captionFixCount, sameWords, readFirstCount, videoWaitingCount, SCHEDULE_NOTE, needsTimezone, scheduleSummary } from '../../../utils/contentBatch';
import AssetReview from '../../common/AssetReview';

const MiniSpinner = () => <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-primary-200 border-t-primary-600" role="status" aria-label="Working" />;

const PLATFORM_OPTIONS = ['instagram', 'facebook', 'linkedin', 'tiktok'];

function GenerateForm({ organizationId, onGenerated }) {
  const [count, setCount] = useState(7);
  const [platforms, setPlatforms] = useState(['instagram', 'facebook']);
  const [startDate, setStartDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [productName, setProductName] = useState('');
  const [generate, { isLoading, error }] = useGenerateContentBatchMutation();
  const { data: productsData } = useGetProductsQuery(organizationId, { skip: !organizationId });

  const products = productsData?.products || [];
  const productsWithPhotos = products.filter((p) => p.images?.length > 0);

  const togglePlatform = (p) => setPlatforms((prev) => (prev.includes(p) ? prev.filter((x) => x !== p) : [...prev, p]));

  const handleSubmit = async () => {
    const result = await generate({ organizationId, count, platforms, startDate, productName: productName || undefined });
    if (result.data?.batch) onGenerated(result.data.batch.id);
  };

  return (
    <div className="rounded-2xl bg-white p-6 shadow-sm">
      {products.length > 0 && productsWithPhotos.length === 0 && (
        <div className="mb-4">
          <Notice message="None of your products have photos yet - image and video generation needs a real photo to work from. Add photos to a product, or generated posts will need manual creatives." />
        </div>
      )}
      <div className="flex flex-wrap items-end gap-4">
        <div>
          <label className="text-xs font-medium text-gray-500">Number of days</label>
          <input
            type="number"
            min={1}
            max={20}
            value={count}
            onChange={(e) => setCount(e.target.value)}
            className="mt-1 block w-24 rounded-lg border border-gray-200 px-3 py-2 text-sm"
          />
        </div>
        <div>
          <label className="text-xs font-medium text-gray-500">Starting</label>
          <input
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className="mt-1 block rounded-lg border border-gray-200 px-3 py-2 text-sm"
          />
        </div>
        <div>
          <label className="text-xs font-medium text-gray-500">Product</label>
          <select
            value={productName}
            onChange={(e) => setProductName(e.target.value)}
            className="mt-1 block w-64 rounded-lg border border-gray-200 px-3 py-2 text-sm"
          >
            <option value="">Auto-select the best product for each day</option>
            {productsWithPhotos.map((p) => (
              <option key={p.id} value={p.name}>
                Always use: {p.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-gray-500">Platforms</label>
          <div className="flex gap-2">
            {PLATFORM_OPTIONS.map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => togglePlatform(p)}
                className={`rounded-full px-3 py-1.5 text-xs font-medium capitalize transition ${
                  platforms.includes(p) ? 'bg-primary-500 text-white' : 'bg-gray-100 text-gray-500'
                }`}
              >
                {p}
              </button>
            ))}
          </div>
        </div>
        <Button type="button" onClick={handleSubmit} isLoading={isLoading} className="flex items-center gap-1.5">
          <Sparkles size={15} /> Generate
        </Button>
        <CreditCost action="content_batch_item" units={Math.min(Math.max(Number(count) || 1, 1), 20)} />
        <span id="batch-video-note" className="self-center text-xs text-gray-500">A post that gets a real video is charged for the video as well (up to 5 videos a batch).</span>
      </div>
      <FormError message={error?.data?.message} />
    </div>
  );
}

// One generated caption: read it, and change it right here. Saving re-checks it (a caption that promised something the business never stated is blocked from being scheduled until
// that is edited out), and the post is refreshed with the new verdict. Hashtags are kept as they are.
function CaptionEditor({ caption, organizationId, locked }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(caption.text || '');
  const [save, { isLoading: saving, error }] = useUpdateCaptionMutation();
  const [unchanged, setUnchanged] = useState(false);
  const failed = caption.qualityStatus === 'failed';
  const done = async () => {
    // the same words again is not an edit: nothing is sent, and a blocked caption stays blocked (it says so rather than looking as if the save did something)
    if (sameWords(text, caption.text)) { setUnchanged(true); setEditing(false); return; }
    setUnchanged(false);
    const res = await save({ organizationId, captionId: caption.id, text: text.trim() });
    if (res.data) setEditing(false);
  };
  return (
    <div data-caption={caption.id} data-caption-status={caption.qualityStatus || ''} className={`mt-1 rounded-lg p-2 text-xs ${failed ? 'bg-danger-50' : 'bg-gray-50'}`}>
      <div className="flex items-start justify-between gap-2">
        <span className="font-medium capitalize text-gray-500">{caption.platform}:</span>
        {!editing && !locked && (
          <button type="button" data-caption-edit onClick={() => { setText(caption.text || ''); setUnchanged(false); setEditing(true); }} className="shrink-0 font-medium text-primary-600 hover:underline">Edit</button>
        )}
      </div>
      {editing ? (
        <div className="mt-1">
          <textarea aria-label={`${caption.platform} caption`} data-caption-text value={text} onChange={(e) => setText(e.target.value)} rows={5} maxLength={3000} className="block w-full rounded-lg border border-gray-200 bg-white p-2 text-xs text-ink-900" />
          <div className="mt-1.5 flex items-center gap-3">
            <button type="button" data-caption-save disabled={saving || !text.trim()} onClick={done} className="rounded-lg bg-primary-500 px-3 py-1 font-medium text-white hover:bg-primary-600 disabled:opacity-50">{saving ? 'Saving…' : 'Save caption'}</button>
            <button type="button" onClick={() => setEditing(false)} className="text-gray-500 hover:underline">Cancel</button>
            <span className="ml-auto text-gray-400">{text.length}/3000</span>
          </div>
          {error && <p role="alert" className="mt-1 text-danger-500">{error?.data?.message || 'That did not save. Try again.'}</p>}
        </div>
      ) : (
        <p className="mt-0.5 whitespace-pre-wrap text-ink-900">{caption.text}</p>
      )}
      {caption.hashtags?.length > 0 && !editing && <p className="mt-0.5 text-primary-600">{caption.hashtags.map((h) => `#${String(h).replace(/^#/, '')}`).join(' ')}</p>}
      {unchanged && failed && !editing && <p data-caption-unchanged className="mt-1 font-medium text-danger-600">You did not change the words, so this caption is still blocked. Change what is listed below, then save.</p>}
      {failed && !editing && (
        <div data-caption-blocked className="mt-1.5 text-danger-600">
          <p className="font-medium">This caption cannot be scheduled yet. Edit it, then approve the post.</p>
          <ul className="mt-0.5 list-disc pl-4">{(caption.qualityReasons || ['It did not pass the quality check.']).map((r, i) => <li key={i}>{r}</li>)}</ul>
        </div>
      )}
    </div>
  );
}

function ItemCard({ item, organizationId, socialAccounts, paused = false }) {
  const [regenHook, { isLoading: rHook }] = useRegenerateBatchItemHookMutation();
  const [regenCaptions, { isLoading: rCaptions }] = useRegenerateBatchItemCaptionsMutation();
  const [regenCreative, { isLoading: rCreative, error: creativeError }] = useRegenerateBatchItemCreativeMutation();
  const [regenVideo, { isLoading: rVideo, error: videoError }] = useRegenerateBatchItemVideoMutation();
  const [regenCarousel, { isLoading: rCarousel, error: carouselError }] = useRegenerateBatchItemCarouselMutation();
  const [switchType, { isLoading: switching, error: switchError }] = useSwitchBatchItemContentTypeMutation();
  const costOf = useCostLookup();
  const [regenAudio, { isLoading: rAudio }] = useRegenerateBatchItemAudioMutation();
  const [approve, { isLoading: approving, error: approveError }] = useApproveBatchItemMutation();
  // The account each platform posts from: the connected one by default (or the person's own pick; "Skip this platform" is a pick too).
  const [picked, setPicked] = useState({});
  const platformList = (item.captions || []).map((c) => c.platform);
  const defaults = defaultAccounts(socialAccounts, platformList);
  const accountsByPlatform = Object.fromEntries(platformList.map((p) => [p, p in picked ? (picked[p] || undefined) : defaults[p]]).filter(([, v]) => v));
  const missingAccount = platformsWithoutAccount(item.captions, socialAccounts);
  const noAccountChosen = Object.keys(accountsByPlatform).length === 0;
  // a caption that failed its quality check has to be edited before the post can be scheduled to that platform
  const blockedCaptions = (item.captions || []).filter((c) => c.qualityStatus === 'failed' && accountsByPlatform[c.platform]);
  const [scheduledAt, setScheduledAt] = useState(''); // empty = the day's planned time, in the business time zone (the server works it out)

  const [retry, { isLoading: retrying, error: retryError }] = useRetryBatchItemMutation();

  const entry = item.calendarEntry;
  const state = itemState(item);

  // a post that is still waiting or being written is only a placeholder: there is nothing to edit yet
  if (state.kind === 'waiting' || state.kind === 'working') {
    return (
      <div id={`batch-item-${item.id}`} data-item-state={state.kind} className="rounded-xl bg-white p-5 shadow-sm">
        <p className="text-xs text-gray-400">{entry?.scheduledDate} · {entry?.format} · {entry?.pillarName}</p>
        <p className="font-medium text-ink-900">{entry?.topic}</p>
        <p className="mt-2 flex items-center gap-2 text-sm text-gray-500">{state.kind === 'working' && <MiniSpinner />} {paused && state.kind === 'waiting' ? 'Paused: not started, not charged' : state.label}</p>
      </div>
    );
  }

  return (
    <div id={`batch-item-${item.id}`} data-item-state={state.kind} className="rounded-xl bg-white p-5 shadow-sm">
      {canRetry(item) && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
          <span id={`batch-item-error-${item.id}`}>{state.label}</span>
          <Button type="button" className="text-xs" isLoading={retrying} onClick={() => retry({ organizationId, itemId: item.id })}>Try again</Button>
        </div>
      )}
      <FormError message={retryError?.data?.message} />
      <div className="flex items-center justify-between">
        <div>
          <p className="text-xs text-gray-400">{entry?.scheduledDate} · {entry?.format} · {entry?.pillarName}</p>
          <p className="font-medium text-ink-900">{entry?.topic}</p>
        </div>
        {item.status === 'scheduled' && (
          <span className="flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-1 text-xs font-medium text-emerald-700">
            <Check size={12} /> Scheduled
          </span>
        )}
        {item.status !== 'scheduled' && item.status !== 'failed' && (() => {
          const badge = waitingForVideo(item) ? 'video' : item.needsReview ? 'read-first' : isSchedulable(item) ? 'ready' : null;
          if (!badge) return null;
          return (
            <span data-item-badge={badge} className={`rounded-full px-2 py-1 text-xs font-medium ${badge === 'ready' ? 'bg-green-100 text-green-700' : 'bg-amber-100 text-amber-700'}`}>
              {badge === 'video' ? 'Video being made' : badge === 'read-first' ? 'Read first' : 'Ready'}
            </span>
          );
        })()}
      </div>

      <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <div className="mb-1 flex items-center justify-between">
            <p className="text-xs font-medium text-gray-500">Hook</p>
            <button type="button" onClick={() => regenHook({ organizationId, itemId: item.id })} disabled={rHook} title={['Regenerate the hook', costOf('content_item_hook')].filter(Boolean).join('. ')} aria-label={['Regenerate the hook', costOf('content_item_hook')].filter(Boolean).join('. ')} className="text-gray-400 hover:text-primary-600">
              <RefreshCw size={13} className={rHook ? 'animate-spin' : ''} />
            </button>
          </div>
          <p className="text-sm text-ink-900">{item.hook?.text || '—'}</p>

          <div className="mb-1 mt-3 flex items-center justify-between">
            <p className="text-xs font-medium text-gray-500">Captions</p>
            <button type="button" onClick={() => regenCaptions({ organizationId, itemId: item.id })} disabled={rCaptions} title={['Regenerate the captions', costOf('content_item_captions')].filter(Boolean).join('. ')} aria-label={['Regenerate the captions', costOf('content_item_captions')].filter(Boolean).join('. ')} className="text-gray-400 hover:text-primary-600">
              <RefreshCw size={13} className={rCaptions ? 'animate-spin' : ''} />
            </button>
          </div>
          {item.captions?.map((c) => (
            <CaptionEditor key={c.id} caption={c} organizationId={organizationId} locked={item.status === 'scheduled'} />
          ))}

          <div className="mb-1 mt-3 flex items-center justify-between">
            <p className="flex items-center gap-1 text-xs font-medium text-gray-500"><Music size={12} /> Audio suggestion</p>
            <button type="button" onClick={() => regenAudio({ organizationId, itemId: item.id })} disabled={rAudio} title={['Regenerate the audio suggestion', costOf('content_item_audio')].filter(Boolean).join('. ')} aria-label={['Regenerate the audio suggestion', costOf('content_item_audio')].filter(Boolean).join('. ')} className="text-gray-400 hover:text-primary-600">
              <RefreshCw size={13} className={rAudio ? 'animate-spin' : ''} />
            </button>
          </div>
          <p className="text-xs text-gray-500">{item.audioSuggestion || 'A mood/genre to search for, not a specific song — see it once generated.'}</p>
        </div>

        <div>
          <div className="mb-1 flex items-center justify-between">
            <p className="text-xs font-medium text-gray-500">
              {item.video ? `Video (${item.video.videoStyle})` : item.carousel ? 'Carousel' : 'Creative'}
            </p>
            {item.video ? (
              <button type="button" onClick={() => regenVideo({ organizationId, itemId: item.id })} disabled={rVideo} title={['Regenerate the video', costOf('content_item_video')].filter(Boolean).join('. ')} aria-label={['Regenerate the video', costOf('content_item_video')].filter(Boolean).join('. ')} className="text-gray-400 hover:text-primary-600">
                <RefreshCw size={13} className={rVideo ? 'animate-spin' : ''} />
              </button>
            ) : item.carousel ? (
              <button type="button" onClick={() => regenCarousel({ organizationId, itemId: item.id })} disabled={rCarousel} title={['Regenerate the carousel', costOf('content_item_carousel')].filter(Boolean).join('. ')} aria-label={['Regenerate the carousel', costOf('content_item_carousel')].filter(Boolean).join('. ')} className="text-gray-400 hover:text-primary-600">
                <RefreshCw size={13} className={rCarousel ? 'animate-spin' : ''} />
              </button>
            ) : (
              <button type="button" onClick={() => regenCreative({ organizationId, itemId: item.id })} disabled={rCreative} title={['Regenerate the image', costOf('content_item_creative')].filter(Boolean).join('. ')} aria-label={['Regenerate the image', costOf('content_item_creative')].filter(Boolean).join('. ')} className="text-gray-400 hover:text-primary-600">
                <RefreshCw size={13} className={rCreative ? 'animate-spin' : ''} />
              </button>
            )}
          </div>
          {!item.videoId && (item.carouselId || item.creativeId) && <AssetReview organizationId={organizationId} sourceType={item.carouselId ? 'carousel' : 'creative'} sourceId={item.carouselId || item.creativeId} />}
          {item.video?.videoUrl ? (
            <video src={item.video.videoUrl} controls loop className="aspect-square w-full rounded-lg bg-black object-cover" />
          ) : item.carousel?.slides?.length > 0 ? (
            <div className="flex gap-1.5 overflow-x-auto">
              {item.carousel.slides.map((slide, i) => (
                <img key={i} src={slide.imageUrl} alt="" className="h-32 w-32 shrink-0 rounded-lg object-cover" />
              ))}
            </div>
          ) : item.creative?.imageUrl ? (
            <img src={item.creative.imageUrl} alt={entry?.topic} className="aspect-square w-full rounded-lg object-cover" />
          ) : waitingForVideo(item) ? (
            <div data-video-pending className="flex aspect-square w-full flex-col items-center justify-center gap-2 rounded-lg bg-gray-50 text-gray-500">
              <MiniSpinner />
              <p className="px-4 text-center text-xs">The video is being made. It joins this post by itself when it is ready; you are only charged if it is delivered.</p>
            </div>
          ) : (
            <div className="flex aspect-square w-full flex-col items-center justify-center gap-2 rounded-lg bg-gray-50 text-gray-400">
              <ImageIcon size={24} />
              <p className="px-4 text-center text-xs">{item.errorMessage || 'No creative yet.'}</p>
            </div>
          )}
          <FormError message={creativeError?.data?.message || videoError?.data?.message || carouselError?.data?.message} />
        </div>
      </div>

      {item.status !== 'scheduled' && (
        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-gray-100 pt-3">
          <span className="text-xs text-gray-400">Switch to:</span>
          {!item.video && (
            ['ugc', 'cinematic', 'voiceover'].map((style) => (
              <button
                key={style}
                type="button"
                onClick={() => switchType({ organizationId, itemId: item.id, targetType: 'video', videoStyle: style })}
                disabled={switching}
                className="rounded-full bg-gray-100 px-2.5 py-1 text-xs font-medium capitalize text-gray-600 hover:bg-gray-200"
              >
                {style} video
              </button>
            ))
          )}
          {!item.carousel && (
            <button
              type="button"
              onClick={() => switchType({ organizationId, itemId: item.id, targetType: 'carousel' })}
              disabled={switching}
              className="rounded-full bg-gray-100 px-2.5 py-1 text-xs font-medium text-gray-600 hover:bg-gray-200"
            >
              Carousel
            </button>
          )}
          {!item.creative && (
            <button
              type="button"
              onClick={() => switchType({ organizationId, itemId: item.id, targetType: 'image' })}
              disabled={switching}
              className="rounded-full bg-gray-100 px-2.5 py-1 text-xs font-medium text-gray-600 hover:bg-gray-200"
            >
              Image
            </button>
          )}
          {switching && <RefreshCw size={13} className="animate-spin text-gray-400" />}
          <CreditCost action="content_item_switch" />
        </div>
      )}
      <FormError message={switchError?.data?.message} />

      {item.status === 'scheduled' && (
        <p data-scheduled-links className="mt-3 text-xs text-gray-500">
          Approved and scheduled. See it in <Link href="/content/scheduled" className="font-medium text-primary-600 hover:underline">Scheduled</Link> or on the <Link href="/content-calendar" className="font-medium text-primary-600 hover:underline">Calendar</Link>.
        </p>
      )}

      {item.status !== 'scheduled' && (
        <div className="mt-4 border-t border-gray-100 pt-4">
          <div className="flex flex-wrap items-end gap-3">
            {item.captions?.map((c) => (
              <div key={c.platform}>
                <label className="text-xs capitalize text-gray-500">{c.platform} account</label>
                <select
                  value={accountsByPlatform[c.platform] || ''}
                  onChange={(e) => setPicked((prev) => ({ ...prev, [c.platform]: e.target.value }))}
                  className="mt-1 block rounded-lg border border-gray-200 px-2 py-1.5 text-xs"
                >
                  <option value="">Skip this platform</option>
                  {socialAccounts.filter((a) => a.platform === c.platform && a.status === 'connected').map((a) => (
                    <option key={a.id} value={a.id}>{a.accountName}</option>
                  ))}
                </select>
              </div>
            ))}
            <div>
              <label className="text-xs text-gray-500">When to post</label>
              <input
                type="datetime-local"
                value={scheduledAt}
                onChange={(e) => setScheduledAt(e.target.value)}
                className="mt-1 block rounded-lg border border-gray-200 px-2 py-1.5 text-xs"
              />
            </div>
            <Button
              type="button"
              onClick={() => approve({ organizationId, itemId: item.id, ...(scheduledAt ? { scheduledAt: new Date(scheduledAt).toISOString() } : {}), accountsByPlatform })}
              isLoading={approving}
              disabled={waitingForVideo(item) || noAccountChosen || blockedCaptions.length > 0}
              title={waitingForVideo(item) ? 'Waiting for the video to finish' : noAccountChosen ? 'Choose an account to post from' : 'Approves this post and schedules it: it goes out by itself at the time you choose'}
              className="text-xs"
            >
              Approve & schedule
            </Button>
          </div>
          <p data-approve-note className="mt-1 text-xs text-gray-400">Approving schedules this post and approves it: it goes out by itself at the time you choose{scheduledAt ? '.' : `, or, if you leave the time empty, at its planned time (${entry?.scheduledDate}${entry?.bestTime ? `, ${entry.bestTime}` : ''}).`}</p>
          {blockedCaptions.length > 0 && (
            <p data-caption-blocks className="mt-1 text-xs text-danger-600">Edit the {blockedCaptions.map((c) => c.platform).join(' and ')} caption above first: it did not pass the quality check.</p>
          )}
          {missingAccount.length > 0 && (
            <p data-no-account className="mt-1 text-xs text-amber-700">No connected {missingAccount.join(' / ')} account. <Link href="/settings/accounts?view=social" className="font-medium underline">Connect one</Link> to post there.</p>
          )}
          {noAccountChosen && missingAccount.length === 0 && <p data-choose-account className="mt-1 text-xs text-amber-700">Choose an account above, or this post cannot be scheduled.</p>}
          <FormError message={approveError?.data?.message} />
        </div>
      )}
    </div>
  );
}

// Pause, resume and delete a batch. Pausing lets the post being made right now finish, then starts nothing else (what has not been started has not been charged). Deleting asks first.
function BatchControls({ batch, organizationId, onDeleted }) {
  const [pause, { isLoading: pausing, error: pauseError }] = usePauseContentBatchMutation();
  const [resume, { isLoading: resuming, error: resumeError }] = useResumeContentBatchMutation();
  const [remove, { isLoading: deleting, error: deleteError }] = useDeleteContentBatchMutation();
  const [confirming, setConfirming] = useState(false);
  const a = batchActions(batch);
  const args = { organizationId, batchId: batch.id };
  const handleDelete = async () => { const r = await remove(args); if (r.data) { setConfirming(false); onDeleted(); } };
  return (
    <div data-batch-controls className="mt-3 border-t border-gray-100 pt-3">
      <div className="flex flex-wrap items-center gap-2">
        {a.canPause && <button type="button" data-batch-pause onClick={() => pause(args)} disabled={pausing} className="rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs font-medium text-gray-700 hover:border-gray-300 disabled:opacity-50">{pausing ? 'Pausing…' : 'Pause'}</button>}
        {a.canResume && <button type="button" data-batch-resume onClick={() => resume(args)} disabled={resuming} className="rounded-lg bg-primary-500 px-3 py-1.5 text-xs font-medium text-white hover:bg-primary-600 disabled:opacity-50">{resuming ? 'Resuming…' : 'Resume'}</button>}
        {!confirming && <button type="button" data-batch-delete onClick={() => setConfirming(true)} className="rounded-lg border border-danger-500 px-3 py-1.5 text-xs font-medium text-danger-500 hover:bg-danger-50">Delete batch</button>}
      </div>
      {a.canPause && <p className="mt-1 text-xs text-gray-400">Pause stops after the post being made right now. Posts that have not started are not charged.</p>}
      {confirming && (
        <div data-batch-delete-confirm className="mt-2 rounded-lg bg-danger-50 p-3 text-xs text-gray-700">
          <p className="font-medium text-ink-900">Delete this batch?</p>
          <p className="mt-1">
            {a.canPause ? 'It stops now; the post being made right now is not kept or charged. ' : ''}
            The batch, its posts that are not scheduled and their planned days on the calendar are removed. Posts already scheduled or published stay. Pictures and videos already made stay in your Library.
          </p>
          <div className="mt-2 flex gap-2">
            <button type="button" data-batch-delete-yes onClick={handleDelete} disabled={deleting} className="rounded-lg bg-danger-500 px-3 py-1.5 font-medium text-white disabled:opacity-50">{deleting ? 'Deleting…' : 'Yes, delete it'}</button>
            <button type="button" onClick={() => setConfirming(false)} className="rounded-lg border border-gray-200 bg-white px-3 py-1.5 font-medium text-gray-700">Keep it</button>
          </div>
        </div>
      )}
      <FormError message={pauseError?.data?.message || resumeError?.data?.message || deleteError?.data?.message} />
    </div>
  );
}

// "Approve & schedule all the ready posts at once": one account per platform, every ready post at its planned time (in the business's time zone), each one approved so it goes out by itself.
function ScheduleAll({ batch, organizationId, socialAccounts }) {
  const [autoSchedule, { isLoading, error }] = useAutoScheduleContentBatchMutation();
  const [picked, setPicked] = useState({});
  const [result, setResult] = useState(null);
  const platforms = batch.platforms || [];
  const defaults = defaultAccounts(socialAccounts, platforms);
  const accountsByPlatform = Object.fromEntries(platforms.map((p) => [p, p in picked ? (picked[p] || undefined) : defaults[p]]).filter(([, v]) => v));
  const noAccount = Object.keys(accountsByPlatform).length === 0;
  const ready = schedulableCount(batch); const readFirst = readFirstCount(batch); const videos = videoWaitingCount(batch);
  const running = isBatchActive(batch);
  if (!batch.items || (ready === 0 && readFirst === 0 && videos === 0 && !result)) return null;
  const go = async () => { const r = await autoSchedule({ organizationId, batchId: batch.id, accountsByPlatform }); if (r.data) setResult(r.data); };
  const summary = result ? scheduleSummary(result) : null;
  return (
    <div id="schedule-all" className="mt-6 rounded-2xl bg-white p-5 shadow-sm">
      <p className="font-display text-base font-semibold text-ink-900">Schedule the ready posts</p>
      <p className="mt-1 text-xs text-gray-500">Each ready post is scheduled for its planned day and time and approved, so it goes out by itself. Or approve posts one at a time below.</p>
      <div className="mt-3 flex flex-wrap items-end gap-3">
        {platforms.map((p) => (
          <div key={p}>
            <label className="text-xs capitalize text-gray-500">{p} account</label>
            <select data-schedule-account={p} value={accountsByPlatform[p] || ''} onChange={(e) => setPicked((prev) => ({ ...prev, [p]: e.target.value }))} className="mt-1 block rounded-lg border border-gray-200 px-2 py-1.5 text-xs">
              <option value="">Skip this platform</option>
              {socialAccounts.filter((a) => a.platform === p && a.status === 'connected').map((a) => <option key={a.id} value={a.id}>{a.accountName}</option>)}
            </select>
          </div>
        ))}
      </div>
      {platformsWithoutAccount(platforms.map((p) => ({ platform: p })), socialAccounts).length > 0 && (
        <p data-no-account className="mt-2 text-xs text-amber-700">No connected {platformsWithoutAccount(platforms.map((p) => ({ platform: p })), socialAccounts).join(' / ')} account. <Link href="/settings/accounts?view=social" className="font-medium underline">Connect one</Link> to post there.</p>
      )}
      <div id="schedule-note" className="mt-3 rounded-lg bg-gray-50 px-3 py-2 text-xs text-gray-600">
        <p>{SCHEDULE_NOTE}</p>
        {captionFixCount(batch) > 0 && <p data-caption-fix className="mt-1 text-danger-600">{captionFixCount(batch)} post{captionFixCount(batch) === 1 ? ' has' : 's have'} a caption to fix first (press Edit under the caption). {captionFixCount(batch) === 1 ? 'It is' : 'They are'} skipped until then.</p>}
        {readFirst > 0 && <p data-read-first className="mt-1 text-amber-700">{readFirst} post{readFirst === 1 ? '' : 's'} marked "Read first".</p>}
        {videos > 0 && <p data-videos-waiting className="mt-1 text-amber-700">{videos} post{videos === 1 ? ' is' : 's are'} waiting for a video; {videos === 1 ? 'it' : 'they'} can be scheduled when {videos === 1 ? 'it is' : 'they are'} ready.</p>}
      </div>
      <FormError message={error?.data?.message} />
      {needsTimezone(error) && <p id="timezone-needed" className="mt-2 text-sm"><Link href="/settings/workspace" className="font-medium text-primary-600 underline">Set your business time zone</Link>, then press the button again.</p>}
      <div className="mt-3 flex justify-end">
        <Button type="button" onClick={go} isLoading={isLoading} disabled={ready === 0 || running || noAccount}>
          {running ? 'Still making your posts…' : noAccount ? 'Choose an account first' : ready === 0 ? 'Nothing ready to schedule' : `Approve & schedule ${ready} ready day${ready === 1 ? '' : 's'}`}
        </Button>
      </div>
      {summary && (
        <div id="schedule-result" className="mt-4 space-y-2">
          <Notice message={summary.headline} />
          {summary.done.length > 0 && (
            <ul id="scheduled-times" className="max-h-40 list-disc space-y-0.5 overflow-y-auto pl-5 text-xs text-gray-600">
              {summary.done.map((d) => <li key={d.itemId}>{d.date}{d.localTime ? ` at ${d.localTime.slice(11)}` : ''}</li>)}
            </ul>
          )}
          {summary.skipped.length > 0 && (
            <div className="space-y-2">
              {summary.skipped.map((x) => (
                <div key={x.itemId} className="rounded-lg border border-amber-100 bg-amber-50 p-3 text-sm">
                  <p className="font-medium text-ink-900">{x.date} - {x.topic || 'Untitled'}</p>
                  <p className="mt-1 text-xs text-amber-700">{x.reason}</p>
                </div>
              ))}
              <p className="text-xs text-gray-400">These stay below, ready to fix and approve one at a time.</p>
            </div>
          )}
          {summary.done.length > 0 && <p className="text-xs text-gray-500">See them in <Link href="/content/scheduled" className="font-medium text-primary-600 hover:underline">Scheduled</Link> or on the <Link href="/content-calendar" className="font-medium text-primary-600 hover:underline">Calendar</Link>.</p>}
        </div>
      )}
    </div>
  );
}

export default function BatchesPanel() {
  const activeOrganizationId = useSelector((state) => state.workspace.activeOrganizationId);
  const router = useRouter();
  const [activeBatchId, setActiveBatchId] = useState(null);
  // Drafts links here with ?batch=<id>: that batch opens
  useEffect(() => { if (router.isReady && router.query.batch) setActiveBatchId(Number(router.query.batch) || null); }, [router.isReady, router.query.batch]);

  // the batch is made in the background: ask again every few seconds while it is being made, then stop
  const [listActive, setListActive] = useState(false);
  const [batchActive, setBatchActive] = useState(false);
  const listPoll = useBatchPolling(listActive || batchActive);
  const batchPoll = useBatchPolling(batchActive);
  const { data: batchesData, isLoading: batchesLoading } = useGetContentBatchesQuery(activeOrganizationId, { skip: !activeOrganizationId, pollingInterval: listPoll });
  // the newest batch is open until another is picked (its pill already looks selected, so its posts must be showing too)
  const shownBatchId = activeBatchId || batchesData?.batches?.[0]?.id || null;
  const { data: batchData, isLoading: batchLoading } = useGetContentBatchQuery(
    { organizationId: activeOrganizationId, batchId: shownBatchId },
    { skip: !shownBatchId, pollingInterval: batchPoll }
  );
  const batchIsActive = isBatchBusy(batchData?.batch); // still being made, or a video is still joining a post
  const listHasActive = (batchesData?.batches || []).some(isBatchBusy);
  useEffect(() => { setBatchActive(batchIsActive); }, [batchIsActive]);
  useEffect(() => { setListActive(listHasActive); }, [listHasActive]);
  const { data: accountsData } = useGetSocialAccountsQuery(activeOrganizationId, { skip: !activeOrganizationId });
  const { data: spendData } = useGetReelSpendSummaryQuery(activeOrganizationId, { skip: !activeOrganizationId });

  if (batchesLoading) return <div className="flex justify-center py-12"><Spinner /></div>;

  const batches = batchesData?.batches || [];
  const socialAccounts = accountsData?.accounts || [];

  return (
    <>
      <p data-panel-intro className="text-sm text-gray-500">Generate real, complete posts — hook, captions, hashtags, creative, and an audio suggestion — for however many days you want, in one go.</p>
      {spendData?.reelsGeneratedThisMonth > 0 && (
        <p className="mt-2 text-sm text-gray-500">
          <span className="font-medium text-ink-900">{spendData.reelsGeneratedThisMonth} AI video(s)</span> generated this month —
          roughly <span className="font-medium text-ink-900">${spendData.estimatedSpendThisMonthUsd.toFixed(2)}</span> in real generation
          cost (an estimate at ~${spendData.perVideoEstimateUsd.toFixed(2)}/video, not a reconciled bill).
        </p>
      )}
      <Notice message="Audio suggestions are a real mood/genre to search for in Instagram or TikTok's own audio picker — this doesn't select or embed actual songs, since that needs a licensed music catalog." />

      <div className="mt-6">
        <GenerateForm organizationId={activeOrganizationId} onGenerated={setActiveBatchId} />
      </div>

      {batches.length > 0 && (
        <div className="mt-4 flex gap-2 overflow-x-auto">
          {batches.map((b) => (
            <button
              key={b.id}
              type="button"
              onClick={() => setActiveBatchId(b.id)}
              className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-medium ${
                shownBatchId === b.id ? 'bg-primary-500 text-white' : 'bg-gray-100 text-gray-500'
              }`}
            >
              {b.startDate} · {b.requestedCount} days · {batchStatusLabel(b.status)}
            </button>
          ))}
        </div>
      )}

      {shownBatchId && batchData?.batch && (
        <div id="batch-progress" data-batch-status={batchData.batch.status} className="mt-4 rounded-xl bg-white p-4 text-sm shadow-sm">
          <div className="flex items-center gap-2 text-ink-900">{isBatchActive(batchData.batch) && <MiniSpinner />}<span id="batch-progress-line">{progressLine(batchData.batch)}</span></div>
          {isBatchActive(batchData.batch) && progressOf(batchData.batch).total > 0 && (
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-gray-100"><div className="h-full bg-primary-500 transition-all" style={{ width: `${Math.round((progressOf(batchData.batch).done / progressOf(batchData.batch).total) * 100)}%` }} /></div>
          )}
          {isBatchActive(batchData.batch) && <p className="mt-2 text-xs text-gray-400">This keeps going if you leave this page. Come back any time.</p>}
          <BatchControls batch={batchData.batch} organizationId={activeOrganizationId} onDeleted={() => setActiveBatchId(null)} />
        </div>
      )}

      {batchData?.batch && <ScheduleAll key={batchData.batch.id} batch={batchData.batch} organizationId={activeOrganizationId} socialAccounts={socialAccounts} />}

      <div className="mt-6 flex flex-col gap-4">
        {batchLoading && <Spinner />}
        {batchData?.batch?.items?.map((item) => (
          <ItemCard key={item.id} item={item} organizationId={activeOrganizationId} socialAccounts={socialAccounts} paused={isBatchPaused(batchData.batch)} />
        ))}
        {!shownBatchId && batches.length === 0 && <p className="text-sm text-gray-400">Generate your first batch above.</p>}
      </div>
    </>
  );
}
