// Moved here from its own page (/content-batches): the batches panel of Content > Library. The page body is unchanged apart from the page frame, so nothing it did is lost.
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useSelector } from 'react-redux';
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
} from '../../../store/api/contentBatchApi';
import { useGetSocialAccountsQuery } from '../../../store/api/socialAccountApi';
import { useGetReelSpendSummaryQuery } from '../../../store/api/videoApi';
import { useGetProductsQuery } from '../../../store/api/productApi';
import Button from '../../common/Button';
import Notice from '../../common/Notice';
import FormError from '../../common/FormError';
import Spinner from '../../common/Spinner';
import CreditCost, { useCostLookup } from '../../common/CreditCost';
import useBatchPolling from '../../../hooks/useBatchPolling';
import { isBatchActive, isBatchBusy, progressLine, progressOf, batchStatusLabel, itemState, canRetry, waitingForVideo } from '../../../utils/contentBatch';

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

function ItemCard({ item, organizationId, socialAccounts }) {
  const [regenHook, { isLoading: rHook }] = useRegenerateBatchItemHookMutation();
  const [regenCaptions, { isLoading: rCaptions }] = useRegenerateBatchItemCaptionsMutation();
  const [regenCreative, { isLoading: rCreative, error: creativeError }] = useRegenerateBatchItemCreativeMutation();
  const [regenVideo, { isLoading: rVideo, error: videoError }] = useRegenerateBatchItemVideoMutation();
  const [regenCarousel, { isLoading: rCarousel, error: carouselError }] = useRegenerateBatchItemCarouselMutation();
  const [switchType, { isLoading: switching, error: switchError }] = useSwitchBatchItemContentTypeMutation();
  const costOf = useCostLookup();
  const [regenAudio, { isLoading: rAudio }] = useRegenerateBatchItemAudioMutation();
  const [approve, { isLoading: approving, error: approveError }] = useApproveBatchItemMutation();
  const [accountsByPlatform, setAccountsByPlatform] = useState({});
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
        <p className="mt-2 flex items-center gap-2 text-sm text-gray-500">{state.kind === 'working' && <MiniSpinner />} {state.label}</p>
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
            <div key={c.id} className="mt-1 rounded-lg bg-gray-50 p-2 text-xs">
              <span className="font-medium capitalize text-gray-500">{c.platform}: </span>
              <span className="text-ink-900">{c.text}</span>
              {c.hashtags?.length > 0 && <p className="mt-0.5 text-primary-600">{c.hashtags.map((h) => `#${h}`).join(' ')}</p>}
            </div>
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
                  onChange={(e) => setAccountsByPlatform((prev) => ({ ...prev, [c.platform]: e.target.value || undefined }))}
                  className="mt-1 block rounded-lg border border-gray-200 px-2 py-1.5 text-xs"
                >
                  <option value="">Skip this platform</option>
                  {socialAccounts.filter((a) => a.platform === c.platform).map((a) => (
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
              disabled={waitingForVideo(item)}
              title={waitingForVideo(item) ? 'Waiting for the video to finish' : 'Approves this post and schedules it: it goes out by itself at the time you choose'}
              className="text-xs"
            >
              Approve & schedule
            </Button>
          </div>
          <p data-approve-note className="mt-1 text-xs text-gray-400">Approving schedules this post and approves it: it goes out by itself at the time you choose{scheduledAt ? '.' : `, or, if you leave the time empty, at its planned time (${entry?.scheduledDate}${entry?.bestTime ? `, ${entry.bestTime}` : ''}).`}</p>
          <FormError message={approveError?.data?.message} />
        </div>
      )}
    </div>
  );
}

export default function BatchesPanel() {
  const activeOrganizationId = useSelector((state) => state.workspace.activeOrganizationId);
  const [activeBatchId, setActiveBatchId] = useState(null);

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

      {batchData?.batch && (
        <div id="batch-progress" data-batch-status={batchData.batch.status} className="mt-4 rounded-xl bg-white p-4 text-sm shadow-sm">
          <div className="flex items-center gap-2 text-ink-900">{isBatchActive(batchData.batch) && <MiniSpinner />}<span id="batch-progress-line">{progressLine(batchData.batch)}</span></div>
          {isBatchActive(batchData.batch) && progressOf(batchData.batch).total > 0 && (
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-gray-100"><div className="h-full bg-primary-500 transition-all" style={{ width: `${Math.round((progressOf(batchData.batch).done / progressOf(batchData.batch).total) * 100)}%` }} /></div>
          )}
          {isBatchActive(batchData.batch) && <p className="mt-2 text-xs text-gray-400">This keeps going if you leave this page. Come back any time.</p>}
        </div>
      )}

      <div className="mt-6 flex flex-col gap-4">
        {batchLoading && <Spinner />}
        {batchData?.batch?.items?.map((item) => (
          <ItemCard key={item.id} item={item} organizationId={activeOrganizationId} socialAccounts={socialAccounts} />
        ))}
        {!shownBatchId && batches.length === 0 && <p className="text-sm text-gray-400">Generate your first batch above.</p>}
      </div>
    </>
  );
}
