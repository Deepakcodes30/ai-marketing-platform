import { useState, useMemo, useEffect } from 'react';
import Link from 'next/link';
import { useSelector } from 'react-redux';
import {
  useGetCalendarEntriesQuery,
  useCreateCalendarEntryMutation,
  useUpdateCalendarEntryMutation,
  useDeleteCalendarEntryMutation,
  useClearCalendarMonthMutation,
  useDuplicateCalendarEntryMutation,
  useRegenerateCalendarEntryMutation,
} from '../../store/api/calendarEntryApi';
import { useGenerateContentBatchMutation, useAutoScheduleContentBatchMutation, useGetContentBatchQuery, useRetryBatchItemMutation } from '../../store/api/contentBatchApi';
import useBatchPolling from '../../hooks/useBatchPolling';
import { isBatchActive, isBatchBusy, progressLine, progressOf, itemState, canRetry, waitingForVideo, schedulableCount, readFirstCount, videoWaitingCount, SCHEDULE_NOTE, needsTimezone, scheduleSummary } from '../../utils/contentBatch';
import { useGetProductsQuery } from '../../store/api/productApi';
import { useGetSocialAccountsQuery } from '../../store/api/socialAccountApi';
import { useGetSocialPostsQuery } from '../../store/api/socialPostApi';
import { entryState, ENTRY_STATE_LABEL, chipText, postsWithoutEntry, clockOf } from '../../utils/content';
import EntryPostPanel from '../../components/calendar/EntryPostPanel';
import AppLayout from '../../components/layout/AppLayout';
import PageHeader from '../../components/common/PageHeader';
import Modal from '../../components/common/Modal';
import TextField from '../../components/common/TextField';
import TextArea from '../../components/common/TextArea';
import SelectField from '../../components/common/SelectField';
import Button from '../../components/common/Button';
import FormError from '../../components/common/FormError';
import Notice from '../../components/common/Notice';
import Spinner from '../../components/common/Spinner';
import { useAuthGuard } from '../../hooks/useAuthGuard';
import { useWorkspaceGuard } from '../../hooks/useWorkspaceGuard';
import CreditCost from '../../components/common/CreditCost';

const WEEKDAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const STATUS_OPTIONS = ['planned', 'published', 'skipped'];
const PLATFORM_OPTIONS = ['instagram', 'facebook'];
const FORMATS_BY_PLATFORM = {
  instagram: ['Single image post', 'Carousel', 'Reel', 'Story'],
  facebook: ['Single image post', 'Carousel', 'Video', 'Story'],
};

const pad = (n) => String(n).padStart(2, '0');
const toDateStr = (year, month, day) => `${year}-${pad(month + 1)}-${pad(day)}`;

// Chip color says where the day stands: grey and struck through when rejected, amber when something waits for approval, blue once a post is scheduled (it will go out),
// green once published, red when publishing failed, and a plain dashed outline for a day that is only PLANNED (nothing made from it yet).
const CHIP_STYLE = {
  rejected: 'bg-gray-100 text-gray-400 line-through',
  awaiting: 'bg-amber-50 text-amber-700',
  published: 'bg-emerald-50 text-emerald-700',
  scheduled: 'bg-primary-100 text-primary-800',
  failed: 'bg-danger-50 text-danger-600',
  planned: 'border border-dashed border-gray-300 bg-white text-gray-500',
};
function getChipStyle(entry) {
  const state = entryState(entry);
  if (state === 'planned' && entry.approvalStatus === 'pending') return CHIP_STYLE.awaiting;
  return CHIP_STYLE[state];
}

function getMonthGrid(year, month) {
  const firstWeekday = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const daysInPrevMonth = new Date(year, month, 0).getDate();
  const prevMonth = month === 0 ? 11 : month - 1;
  const prevYear = month === 0 ? year - 1 : year;
  const nextMonth = month === 11 ? 0 : month + 1;
  const nextYear = month === 11 ? year + 1 : year;

  const cells = [];
  for (let i = firstWeekday - 1; i >= 0; i--) {
    const day = daysInPrevMonth - i;
    cells.push({ day, currentMonth: false, dateStr: toDateStr(prevYear, prevMonth, day) });
  }
  for (let day = 1; day <= daysInMonth; day++) {
    cells.push({ day, currentMonth: true, dateStr: toDateStr(year, month, day) });
  }
  let nextDay = 1;
  while (cells.length % 7 !== 0) {
    cells.push({ day: nextDay, currentMonth: false, dateStr: toDateStr(nextYear, nextMonth, nextDay) });
    nextDay += 1;
  }
  return cells;
}

function QuickAddModal({ date, onClose, organizationId }) {
  const [platforms, setPlatforms] = useState([]);
  const [format, setFormat] = useState('');
  const [pillarName, setPillarName] = useState('');
  const [topic, setTopic] = useState('');
  const [objective, setObjective] = useState('');
  const [hook, setHook] = useState('');
  const [cta, setCta] = useState('');
  const [contentConcept, setContentConcept] = useState('');
  const [mediaFile, setMediaFile] = useState(null);
  const [mediaPreviewUrl, setMediaPreviewUrl] = useState(null);
  const [createEntry, { isLoading, error }] = useCreateCalendarEntryMutation();

  useEffect(() => {
    if (!mediaFile) {
      setMediaPreviewUrl(null);
      return undefined;
    }
    const url = URL.createObjectURL(mediaFile);
    setMediaPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [mediaFile]);

  // Only offer formats that make sense for whichever platform(s) are
  // actually selected - the union across all of them, so a format valid
  // on any selected platform stays available, rather than only showing
  // formats every single selected platform happens to share.
  const availableFormats = [...new Set(platforms.flatMap((p) => FORMATS_BY_PLATFORM[p] || []))];

  const togglePlatform = (p) => {
    setPlatforms((prev) => {
      const next = prev.includes(p) ? prev.filter((x) => x !== p) : [...prev, p];
      // Clear a format that's no longer valid for the newly-selected set,
      // rather than silently submitting a format the platform doesn't support.
      const stillValid = [...new Set(next.flatMap((pl) => FORMATS_BY_PLATFORM[pl] || []))];
      if (format && !stillValid.includes(format)) setFormat('');
      return next;
    });
  };

  const handleFileChange = (e) => setMediaFile(e.target.files?.[0] || null);

  const handleSubmit = async (e) => {
    e.preventDefault();
    const formData = new FormData();
    formData.append('scheduledDate', date);
    if (platforms.length === 1) formData.append('platform', platforms[0]);
    else formData.append('platforms', JSON.stringify(platforms));
    formData.append('format', format);
    if (pillarName) formData.append('pillarName', pillarName);
    if (topic) formData.append('topic', topic);
    if (objective) formData.append('objective', objective);
    if (hook) formData.append('hook', hook);
    if (cta) formData.append('cta', cta);
    if (contentConcept) formData.append('contentConcept', contentConcept);
    if (mediaFile) formData.append('media', mediaFile);

    try {
      await createEntry({ organizationId, formData }).unwrap();
      onClose();
    } catch {
      // surfaced via error
    }
  };

  return (
    <Modal isOpen={!!date} onClose={onClose} title={`Add to ${date || ''}`}>
      <form onSubmit={handleSubmit} className="flex flex-col gap-3">
        <FormError message={error?.data?.message} />

        <div>
          <label className="mb-1 block text-xs font-medium text-gray-500">Platform(s)</label>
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
          {platforms.length === 0 && <p className="mt-1 text-xs text-danger-500">Select at least one platform.</p>}
        </div>

        <SelectField
          id="format"
          label="Format"
          options={availableFormats}
          value={format}
          onChange={(e) => setFormat(e.target.value)}
          disabled={platforms.length === 0}
          required
        />

        <TextField id="pillarName" label="Pillar (optional)" value={pillarName} onChange={(e) => setPillarName(e.target.value)} />
        <TextField id="topic" label="Topic" value={topic} onChange={(e) => setTopic(e.target.value)} />
        <TextField id="objective" label="Objective" placeholder="e.g. Build trust" value={objective} onChange={(e) => setObjective(e.target.value)} />
        <TextField id="hook" label="Hook" value={hook} onChange={(e) => setHook(e.target.value)} />
        <TextField id="cta" label="CTA" placeholder="e.g. Shop now" value={cta} onChange={(e) => setCta(e.target.value)} />
        <TextArea id="contentConcept" label="Content concept" rows={2} value={contentConcept} onChange={(e) => setContentConcept(e.target.value)} />

        <div>
          <label className="mb-1 block text-xs font-medium text-gray-500">Image or video (optional)</label>
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp,video/mp4,video/quicktime,video/webm"
            onChange={handleFileChange}
            className="block w-full text-sm text-gray-500 file:mr-3 file:rounded-lg file:border-0 file:bg-primary-50 file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-primary-700"
          />
          {mediaFile && (
            <div className="mt-2 flex items-center gap-3">
              {mediaFile.type.startsWith('video/') ? (
                <video src={mediaPreviewUrl} className="h-16 w-16 rounded-lg object-cover" muted />
              ) : (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={mediaPreviewUrl} alt="" className="h-16 w-16 rounded-lg object-cover" />
              )}
              <div>
                <p className="text-xs text-gray-500">{mediaFile.name}</p>
                <button
                  type="button"
                  onClick={() => setMediaFile(null)}
                  className="text-xs font-medium text-danger-500 hover:underline"
                >
                  Remove
                </button>
              </div>
            </div>
          )}
        </div>

        <Button type="submit" isLoading={isLoading} disabled={platforms.length === 0 || !format} className="w-fit">
          Add entry{platforms.length > 1 ? ` (${platforms.length} platforms)` : ''}
        </Button>
      </form>
    </Modal>
  );
}

function EntryDetailModal({ entry, onClose, organizationId }) {
  const [updateEntry, { isLoading: updating }] = useUpdateCalendarEntryMutation();
  const [deleteEntry, { isLoading: deleting }] = useDeleteCalendarEntryMutation();
  const [duplicateEntry, { isLoading: duplicating }] = useDuplicateCalendarEntryMutation();
  const [regenerateEntry, { isLoading: regenerating, error: regenerateError }] = useRegenerateCalendarEntryMutation();

  if (!entry) return null;

  const handleStatusChange = (e) => {
    updateEntry({ organizationId, entryId: entry.id, status: e.target.value });
  };

  const handleApprove = () => updateEntry({ organizationId, entryId: entry.id, approvalStatus: 'approved' });
  const handleReject = () => updateEntry({ organizationId, entryId: entry.id, approvalStatus: 'rejected' });

  const handleDelete = async () => {
    await deleteEntry({ organizationId, entryId: entry.id });
    onClose();
  };

  const handleDuplicate = async () => {
    await duplicateEntry({ organizationId, entryId: entry.id });
    onClose();
  };

  const handleRegenerate = () => regenerateEntry({ organizationId, entryId: entry.id });

  return (
    <Modal isOpen={!!entry} onClose={onClose} title={`${entry.platform} · ${entry.format}`} size="xl">
      <div className="flex flex-col gap-3">
        {(() => {
          const imageUrl = entry.creative?.imageUrl || entry.batchItem?.creative?.imageUrl;
          const videoUrl = entry.video?.videoUrl || entry.batchItem?.video?.videoUrl;
          if (imageUrl) return <img src={imageUrl} alt="" className="max-h-64 w-full rounded-xl object-cover" />;
          if (videoUrl) return <video src={videoUrl} controls className="max-h-64 w-full rounded-xl" />;
          return null;
        })()}
        <div className="flex items-center justify-between">
          <p className="text-sm text-gray-400">
            {entry.scheduledDate}
            {entry.pillarName && ` · ${entry.pillarName}`}
          </p>
          <div className="flex items-center gap-2">
          <span
            className={`rounded-full px-2 py-0.5 text-xs font-medium ${
              entry.approvalStatus === 'approved'
                ? 'bg-emerald-50 text-emerald-700'
                : entry.approvalStatus === 'rejected'
                  ? 'bg-gray-100 text-gray-500'
                  : 'bg-amber-50 text-amber-700'
            }`}
          >
            {entry.approvalStatus}
          </span>
          <span data-entry-modal-state className="rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-600">{ENTRY_STATE_LABEL[entryState(entry)]}</span>
          </div>
        </div>

        {entry.topic && (
          <div>
            <p className="text-xs font-medium text-gray-400">Topic</p>
            <p className="text-base text-gray-700">{entry.topic}</p>
          </div>
        )}
        {entry.objective && (
          <div>
            <p className="text-xs font-medium text-gray-400">Objective</p>
            <p className="text-base text-gray-700">{entry.objective}</p>
          </div>
        )}
        {entry.hook && (
          <div>
            <p className="text-xs font-medium text-gray-400">Hook</p>
            <p className="text-base text-gray-700">{entry.hook}</p>
          </div>
        )}
        {entry.contentConcept && (
          <div>
            <p className="text-xs font-medium text-gray-400">Content concept</p>
            <p className="text-base text-gray-700">{entry.contentConcept}</p>
          </div>
        )}
        {entry.cta && (
          <div>
            <p className="text-xs font-medium text-gray-400">CTA</p>
            <p className="text-base text-gray-700">{entry.cta}</p>
          </div>
        )}
        {entry.hashtags?.length > 0 && <p className="text-sm text-gray-400">{entry.hashtags.join(' ')}</p>}
        {entry.bestTime && <p className="text-sm text-gray-400">Best time: {entry.bestTime}</p>}

        <FormError message={regenerateError?.data?.message} />

        <EntryPostPanel entry={entry} organizationId={organizationId} />

        <div className="mt-2 w-40">
          <SelectField
            id="status"
            label="Publish status"
            options={STATUS_OPTIONS}
            value={entry.status}
            onChange={handleStatusChange}
            disabled={updating}
          />
        </div>

        <div className="mt-2 flex flex-wrap gap-2">
          <Button type="button" onClick={handleApprove} disabled={entry.approvalStatus === 'approved'} className="text-xs">
            Approve
          </Button>
          <button
            type="button"
            onClick={handleReject}
            disabled={entry.approvalStatus === 'rejected'}
            className="rounded-lg border border-danger-500 px-4 py-2.5 text-xs font-medium text-danger-500 transition hover:bg-danger-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Reject
          </button>
          <Button type="button" onClick={handleDuplicate} isLoading={duplicating} className="bg-gray-500 text-xs hover:bg-gray-600">
            Duplicate
          </Button>
          <Button type="button" onClick={handleRegenerate} isLoading={regenerating} className="text-xs">
            Regenerate
          </Button>
          <CreditCost action="calendar_regenerate" className="self-center" />
        </div>

        <button
          type="button"
          onClick={handleDelete}
          disabled={deleting}
          className="mt-2 w-fit text-sm font-medium text-danger-500 hover:underline"
        >
          Delete entry
        </button>
      </div>
    </Modal>
  );
}

function AutoGenerateModal({ organizationId, onClose }) {
  const [step, setStep] = useState('form'); // 'form' | 'summary' | 'result'
  const [startDate, setStartDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [endDate, setEndDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 6);
    return d.toISOString().slice(0, 10);
  });
  const [platforms, setPlatforms] = useState(['instagram', 'facebook']);
  const [productName, setProductName] = useState('');
  const [accountsByPlatform, setAccountsByPlatform] = useState({});
  const [batchId, setBatchId] = useState(null);
  const [result, setResult] = useState(null);
  const [detailItem, setDetailItem] = useState(null);

  const { data: productsData } = useGetProductsQuery(organizationId, { skip: !organizationId });
  const { data: accountsData } = useGetSocialAccountsQuery(organizationId, { skip: !organizationId });
  const [generate, { isLoading: generating, error: generateError }] = useGenerateContentBatchMutation();
  const [autoSchedule, { isLoading: scheduling, error: scheduleError }] = useAutoScheduleContentBatchMutation();
  const [batchActive, setBatchActive] = useState(false);
  const batchPoll = useBatchPolling(batchActive);
  const [retryItem, { isLoading: retrying, error: retryError }] = useRetryBatchItemMutation();
  const { data: batchData, isFetching: loadingBatch } = useGetContentBatchQuery({ organizationId, batchId }, { skip: !batchId || step !== 'summary', pollingInterval: batchPoll });

  const productsWithPhotos = (productsData?.products || []).filter((p) => p.images?.length > 0);
  const socialAccounts = accountsData?.accounts || [];
  const batch = batchData?.batch;
  const batchRunning = isBatchActive(batch);
  const batchBusy = isBatchBusy(batch); // still being made, or a video is still joining a post: keep asking
  useEffect(() => { setBatchActive(batchBusy); }, [batchBusy]);
  const readyCount = schedulableCount(batch);
  const readFirst = readFirstCount(batch);
  const videosWaiting = videoWaitingCount(batch);

  useEffect(() => {
    if (new Date(endDate) < new Date(startDate)) setEndDate(startDate);
  }, [startDate, endDate]);

  const togglePlatform = (p) => setPlatforms((prev) => (prev.includes(p) ? prev.filter((x) => x !== p) : [...prev, p]));

  // Matches the backend's own MAX_COUNT cap exactly - shown here so a
  // too-large range is caught before submitting, rather than silently
  // generating fewer days than the button claimed with no explanation.
  const MAX_AUTO_GENERATE_DAYS = 20;
  const requestedDayCount = Math.max(1, Math.round((new Date(endDate) - new Date(startDate)) / 86400000) + 1);
  const dayCount = Math.min(requestedDayCount, MAX_AUTO_GENERATE_DAYS);
  const exceedsMax = requestedDayCount > MAX_AUTO_GENERATE_DAYS;

  const handleGenerate = async () => {
    const res = await generate({ organizationId, count: dayCount, platforms, startDate, productName: productName || undefined });
    if (res.data?.batch) {
      setBatchId(res.data.batch.id);
      setStep('summary');
    }
  };

  const handleConfirmSchedule = async () => {
    const res = await autoSchedule({ organizationId, batchId, accountsByPlatform });
    if (res.data) {
      setResult(res.data);
      setStep('result');
    }
  };

  return (
    <Modal isOpen onClose={onClose} title="Generate content automatically" size="xl">
      {step === 'form' && (
        <div className="space-y-4">
          <p className="text-sm text-gray-500">
            Pick a date range - AI plans, writes, and creates real images for every day, then schedules them all for you.
            You'll see exactly what was generated before anything goes live.
          </p>
          {productsData && productsWithPhotos.length === 0 && (
            <Notice message="None of your products have photos yet - image generation needs a real photo to work from." />
          )}
          <div className="flex flex-wrap gap-3">
            <div>
              <label className="text-xs font-medium text-gray-500">From</label>
              <input
                type="date"
                value={startDate}
                min={new Date().toISOString().slice(0, 10)}
                onChange={(e) => setStartDate(e.target.value)}
                className="mt-1 block rounded-lg border border-gray-200 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-gray-500">To</label>
              <input
                type="date"
                value={endDate}
                min={startDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="mt-1 block rounded-lg border border-gray-200 px-3 py-2 text-sm"
              />
            </div>
          </div>
          <p className="text-xs text-gray-400">{dayCount} day{dayCount === 1 ? '' : 's'} of content will be generated.</p>
          {exceedsMax && (
            <p className="text-xs text-amber-600">
              Your selected range is {requestedDayCount} days, but {MAX_AUTO_GENERATE_DAYS} is the maximum per batch - only the first {MAX_AUTO_GENERATE_DAYS} days will be generated. Run this again for the rest.
            </p>
          )}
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
          <div>
            <label className="text-xs font-medium text-gray-500">Product</label>
            <select
              value={productName}
              onChange={(e) => setProductName(e.target.value)}
              className="mt-1 block w-full rounded-lg border border-gray-200 px-3 py-2 text-sm"
            >
              <option value="">Auto-select the best product for each day</option>
              {productsWithPhotos.map((p) => (
                <option key={p.id} value={p.name}>Always use: {p.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-gray-500">Post from which account?</label>
            <div className="flex flex-wrap gap-3">
              {platforms.map((p) => (
                <div key={p}>
                  <label className="text-xs capitalize text-gray-400">{p}</label>
                  <select
                    value={accountsByPlatform[p] || ''}
                    onChange={(e) => setAccountsByPlatform((prev) => ({ ...prev, [p]: e.target.value || undefined }))}
                    className="mt-1 block rounded-lg border border-gray-200 px-2 py-1.5 text-xs"
                  >
                    <option value="">Skip this platform</option>
                    {socialAccounts.filter((a) => a.platform === p && a.status === 'connected').map((a) => (
                      <option key={a.id} value={a.id}>{a.accountName}</option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
          </div>
          <FormError message={generateError?.data?.message} />
          <p id="batch-video-note" className="text-right text-xs text-gray-500">A post that gets a real video is charged for the video as well (up to 5 videos a batch).</p>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
            <CreditCost action="content_batch_item" units={dayCount} className="self-center" />
            <Button type="button" onClick={handleGenerate} isLoading={generating}>Generate {dayCount} day{dayCount === 1 ? '' : 's'}</Button>
          </div>
        </div>
      )}

      {step === 'summary' && !detailItem && (
        <div className="space-y-4">
          <p className="text-sm text-gray-500">Here's what is being made. Click any card for the full details. Nothing has gone live yet.</p>
          {batch && (
            <div id="batch-progress" data-batch-status={batch.status} className="rounded-lg bg-gray-50 px-3 py-2 text-sm text-ink-900">
              <span id="batch-progress-line">{progressLine(batch)}</span>
              {batchRunning && progressOf(batch).total > 0 && (
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-gray-200"><div className="h-full bg-primary-500 transition-all" style={{ width: `${Math.round((progressOf(batch).done / progressOf(batch).total) * 100)}%` }} /></div>
              )}
              {batchRunning && <p className="mt-1 text-xs text-gray-400">This keeps going if you close this window. You will find it in Content &gt; Library &gt; Batches.</p>}
            </div>
          )}
          {!batch && loadingBatch && <Spinner />}
          {batch && (
            <div className="grid grid-cols-1 gap-4 sm:max-h-[28rem] sm:grid-cols-2 sm:overflow-y-auto sm:pr-1">
              {batch.items?.map((item) => {
                const isReady = item.status === 'ready' && (item.creativeId || item.videoId || item.carouselId);
                const videoComing = item.status === 'ready' && waitingForVideo(item);
                const readFirstItem = isReady && item.needsReview;
                const imageUrl = item.creative?.imageUrl || item.carousel?.coverImageUrl;
                const videoUrl = item.video?.videoUrl;
                const caption = item.captions?.[0]?.text;
                const st = itemState(item);
                if (st.kind === 'waiting' || st.kind === 'working') {
                  return (
                    <div key={item.id} id={`batch-item-${item.id}`} data-item-state={st.kind} className="flex flex-col justify-center rounded-xl border border-dashed border-gray-200 bg-white p-4 text-left">
                      <p className="text-xs font-medium text-gray-400">{item.calendarEntry?.scheduledDate}</p>
                      <p className="mt-0.5 truncate text-sm font-semibold text-ink-900">{item.calendarEntry?.topic || 'Untitled'}</p>
                      <p className="mt-2 flex items-center gap-2 text-xs text-gray-500">
                        {st.kind === 'working' && <span className="inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-primary-200 border-t-primary-600" role="status" aria-label="Working" />}
                        {st.label}
                      </p>
                    </div>
                  );
                }
                return (
                  <div key={item.id} id={`batch-item-${item.id}`} data-item-state={st.kind} className="flex flex-col">
                  <button
                    type="button"
                    onClick={() => setDetailItem(item)}
                    className="overflow-hidden rounded-xl border border-gray-200 bg-white text-left shadow-sm transition hover:border-primary-200 hover:shadow-md"
                  >
                    <div className="relative aspect-square bg-gray-50">
                      {videoUrl ? (
                        <video src={videoUrl} className="h-full w-full object-cover" muted />
                      ) : imageUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={imageUrl} alt="" className="h-full w-full object-cover" />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center px-4 text-center text-xs text-amber-600">
                          {videoComing ? 'The video is being made. It joins this post by itself when it is ready.' : (item.errorMessage || 'No usable content was generated for this day')}
                        </div>
                      )}
                      <span
                        className={`absolute right-2 top-2 rounded-full px-2 py-0.5 text-xs font-medium shadow-sm ${
                          isReady && !readFirstItem ? 'bg-green-100 text-green-700' : 'bg-amber-100 text-amber-700'
                        }`}
                        data-item-badge={videoComing ? 'video' : readFirstItem ? 'read-first' : isReady ? 'ready' : 'attention'}
                      >
                        {videoComing ? 'Video being made' : readFirstItem ? 'Read first' : isReady ? 'Ready' : 'Needs attention'}
                      </span>
                      {videoUrl && (
                        <span className="absolute bottom-2 left-2 rounded-full bg-black/60 px-2 py-0.5 text-xs font-medium text-white">▶ Video</span>
                      )}
                      {item.carousel && (
                        <span className="absolute bottom-2 left-2 rounded-full bg-black/60 px-2 py-0.5 text-xs font-medium text-white">Carousel</span>
                      )}
                    </div>
                    <div className="p-3">
                      <p className="text-xs font-medium text-gray-400">{item.calendarEntry?.scheduledDate}</p>
                      <p className="mt-0.5 truncate text-sm font-semibold text-ink-900">{item.calendarEntry?.topic || 'Untitled'}</p>
                      {caption && <p className="mt-1 line-clamp-2 text-xs text-gray-500">{caption}</p>}
                    </div>
                  </button>
                  {canRetry(item) && (
                    <Button type="button" variant="secondary" className="mt-1 text-xs" isLoading={retrying} onClick={() => retryItem({ organizationId, itemId: item.id })}>Try again</Button>
                  )}
                  </div>
                );
              })}
            </div>
          )}
          <FormError message={scheduleError?.data?.message || retryError?.data?.message} />
          {needsTimezone(scheduleError) && (
            <p id="timezone-needed" className="text-sm"><Link href="/settings/workspace" className="font-medium text-primary-600 underline">Set your business time zone</Link>, then press the button again.</p>
          )}
          {batch && !batchRunning && (readyCount > 0 || readFirst > 0 || videosWaiting > 0) && (
            <div id="schedule-note" className="rounded-lg bg-gray-50 px-3 py-2 text-xs text-gray-600">
              <p>{SCHEDULE_NOTE}</p>
              {readFirst > 0 && <p data-read-first className="mt-1 text-amber-700">{readFirst} post{readFirst === 1 ? '' : 's'} marked "Read first".</p>}
              {videosWaiting > 0 && <p data-videos-waiting className="mt-1 text-amber-700">{videosWaiting} post{videosWaiting === 1 ? ' is' : 's are'} waiting for a video; {videosWaiting === 1 ? 'it' : 'they'} can be scheduled when {videosWaiting === 1 ? 'it arrives' : 'they arrive'}.</p>}
            </div>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={onClose}>{batchRunning ? 'Close (it keeps going)' : 'Close without scheduling'}</Button>
            <Button type="button" onClick={handleConfirmSchedule} isLoading={scheduling} disabled={readyCount === 0 || batchRunning}>
              {batchRunning ? 'Still making your posts…' : readyCount === 0 ? 'Nothing ready to schedule' : `Approve & schedule ${readyCount} ready day${readyCount === 1 ? '' : 's'}`}
            </Button>
          </div>
        </div>
      )}

      {step === 'summary' && detailItem && (
        <div className="space-y-4">
          <button
            type="button"
            onClick={() => setDetailItem(null)}
            className="flex items-center gap-1 text-sm font-medium text-primary-600 hover:underline"
          >
            ← Back to all days
          </button>
          <div className="max-h-[32rem] overflow-y-auto pr-1">
            {(() => {
              const item = detailItem;
              const isReady = item.status === 'ready' && (item.creativeId || item.videoId || item.carouselId);
              const imageUrl = item.creative?.imageUrl || item.carousel?.coverImageUrl;
              const videoUrl = item.video?.videoUrl;
              return (
                <div className="space-y-4">
                  <div className="relative overflow-hidden rounded-xl bg-gray-50">
                    {videoUrl ? (
                      <video src={videoUrl} controls className="max-h-72 w-full object-contain" />
                    ) : imageUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={imageUrl} alt="" className="max-h-72 w-full object-contain" />
                    ) : (
                      <div className="flex h-40 items-center justify-center px-4 text-center text-sm text-amber-600">
                        {item.errorMessage || 'No usable content was generated for this day'}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-xs font-medium text-gray-400">{item.calendarEntry?.scheduledDate} · {item.calendarEntry?.format}</p>
                      <p className="text-lg font-semibold text-ink-900">{item.calendarEntry?.topic || 'Untitled'}</p>
                    </div>
                    <span
                      className={`rounded-full px-2.5 py-1 text-xs font-medium ${
                        isReady ? 'bg-green-100 text-green-700' : 'bg-amber-100 text-amber-700'
                      }`}
                    >
                      {isReady ? 'Ready to schedule' : 'Needs attention'}
                    </span>
                  </div>

                  {!isReady && item.errorMessage && (
                    <Notice message={item.errorMessage} />
                  )}

                  {item.calendarEntry?.objective && (
                    <div>
                      <p className="text-xs font-medium text-gray-400">Objective</p>
                      <p className="text-sm text-gray-700">{item.calendarEntry.objective}</p>
                    </div>
                  )}
                  {item.hook?.text && (
                    <div>
                      <p className="text-xs font-medium text-gray-400">Hook</p>
                      <p className="text-sm text-gray-700">{item.hook.text}</p>
                    </div>
                  )}
                  {item.calendarEntry?.contentConcept && (
                    <div>
                      <p className="text-xs font-medium text-gray-400">Content concept</p>
                      <p className="text-sm text-gray-700">{item.calendarEntry.contentConcept}</p>
                    </div>
                  )}

                  {item.captions?.length > 0 && (
                    <div>
                      <p className="mb-1.5 text-xs font-medium text-gray-400">Caption(s)</p>
                      <div className="space-y-2">
                        {item.captions.map((c) => (
                          <div key={c.id} className="rounded-lg border border-gray-200 bg-gray-50 p-3">
                            <p className="mb-1 text-xs font-medium capitalize text-gray-500">{c.platform}</p>
                            <p className="whitespace-pre-wrap text-sm text-gray-700">{c.text}</p>
                            {c.hashtags?.length > 0 && (
                              <p className="mt-1.5 text-xs text-primary-600">{c.hashtags.map((h) => (h.startsWith('#') ? h : `#${h}`)).join(' ')}</p>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {item.calendarEntry?.bestTime && (
                    <p className="text-xs text-gray-400">Suggested time: {item.calendarEntry.bestTime}</p>
                  )}
                </div>
              );
            })()}
          </div>
          <div className="flex justify-end pt-2">
            <Button type="button" variant="secondary" onClick={() => setDetailItem(null)}>Back to all days</Button>
          </div>
        </div>
      )}

      {step === 'result' && result && (
        <div className="space-y-4">
          <Notice message={scheduleSummary(result).headline} />
          {result.scheduled.length > 0 && (
            <ul id="scheduled-times" className="max-h-40 list-disc space-y-0.5 overflow-y-auto pl-5 text-xs text-gray-600">
              {result.scheduled.map((d) => <li key={d.itemId}>{d.date}{d.localTime ? ` at ${d.localTime.slice(11)}` : ''}</li>)}
            </ul>
          )}
          {result.skipped.length > 0 && (
            <div className="max-h-56 space-y-2 overflow-y-auto">
              {result.skipped.map((s) => (
                <div key={s.itemId} className="rounded-lg border border-amber-100 bg-amber-50 p-3 text-sm">
                  <p className="font-medium text-ink-900">{s.date} - {s.topic || 'Untitled'}</p>
                  <p className="mt-1 text-xs text-amber-700">{s.reason}</p>
                </div>
              ))}
              <p className="text-xs text-gray-400">These days are saved as drafts - use "Generate manually" above to fix and schedule them individually.</p>
            </div>
          )}
          <div className="flex justify-end pt-2">
            <Button type="button" onClick={onClose}>Done</Button>
          </div>
        </div>
      )}
    </Modal>
  );
}

export default function ContentCalendarPage() {
  const { isLoading: authLoading } = useAuthGuard();
  const { isLoading: workspaceLoading } = useWorkspaceGuard();
  const activeOrganizationId = useSelector((state) => state.workspace.activeOrganizationId);

  const today = new Date();
  const [viewYear, setViewYear] = useState(today.getFullYear());
  const [viewMonth, setViewMonth] = useState(today.getMonth());
  const [quickAddDate, setQuickAddDate] = useState(null);
  const [selectedEntry, setSelectedEntry] = useState(null);
  const [showAutoGenerate, setShowAutoGenerate] = useState(false);

  const { data, isLoading: entriesLoading } = useGetCalendarEntriesQuery(activeOrganizationId, {
    skip: !activeOrganizationId,
  });
  const postsQuery = useGetSocialPostsQuery(activeOrganizationId, { skip: !activeOrganizationId });
  const [updateEntry] = useUpdateCalendarEntryMutation();
  const [clearMonth, { isLoading: clearingMonth }] = useClearCalendarMonthMutation();

  const entries = useMemo(() => data?.entries || [], [data]);
  const entriesByDate = useMemo(() => {
    const map = {};
    entries.forEach((e) => {
      if (!map[e.scheduledDate]) map[e.scheduledDate] = [];
      map[e.scheduledDate].push(e);
    });
    return map;
  }, [entries]);

  // posts that did not come from a planned day (written or uploaded directly) still show, on the day they go out
  const looseByDate = useMemo(() => {
    const map = {};
    postsWithoutEntry(postsQuery.data?.posts).forEach((p) => { (map[p.day] = map[p.day] || []).push(p); });
    return map;
  }, [postsQuery.data]);

  const currentMonthEntryCount = useMemo(
    () => entries.filter((e) => e.scheduledDate.startsWith(`${viewYear}-${String(viewMonth + 1).padStart(2, '0')}`)).length,
    [entries, viewYear, viewMonth]
  );

  const handleClearMonth = () => {
    if (currentMonthEntryCount === 0) return;
    const confirmed = window.confirm(
      `Delete all ${currentMonthEntryCount} entr${currentMonthEntryCount === 1 ? 'y' : 'ies'} in ${monthLabel}? This cannot be undone.`
    );
    if (!confirmed) return;
    const lastDay = new Date(viewYear, viewMonth + 1, 0).getDate();
    const from = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-01`;
    const to = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
    clearMonth({ organizationId: activeOrganizationId, from, to });
  };

  // Keep the open detail modal's entry fresh after mutations (approve,
  // reject, regenerate) invalidate and refetch the list.
  const selectedEntryFresh = selectedEntry ? entries.find((e) => e.id === selectedEntry.id) || null : null;

  const cells = useMemo(() => getMonthGrid(viewYear, viewMonth), [viewYear, viewMonth]);
  const todayStr = toDateStr(today.getFullYear(), today.getMonth(), today.getDate());
  const monthLabel = new Date(viewYear, viewMonth, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });

  if (authLoading || workspaceLoading || entriesLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50">
        <Spinner />
      </div>
    );
  }

  const goToPrevMonth = () => {
    if (viewMonth === 0) {
      setViewMonth(11);
      setViewYear(viewYear - 1);
    } else {
      setViewMonth(viewMonth - 1);
    }
  };

  const goToNextMonth = () => {
    if (viewMonth === 11) {
      setViewMonth(0);
      setViewYear(viewYear + 1);
    } else {
      setViewMonth(viewMonth + 1);
    }
  };

  const goToToday = () => {
    setViewYear(today.getFullYear());
    setViewMonth(today.getMonth());
  };

  const handleDragStart = (e, entryId) => {
    e.dataTransfer.setData('text/plain', String(entryId));
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleDragOver = (e) => {
    e.preventDefault();
  };

  const handleDrop = (e, dateStr) => {
    e.preventDefault();
    const entryId = e.dataTransfer.getData('text/plain');
    if (!entryId) return;
    updateEntry({ organizationId: activeOrganizationId, entryId, scheduledDate: dateStr });
  };

  return (
    <AppLayout>
      <PageHeader title="Content calendar" description="Plan, generate, and schedule your content here. Drag any entry on the calendar below to reschedule it." primary={{ label: 'Generate automatically', onClick: () => setShowAutoGenerate(true) }} secondary={[{ label: 'Generate manually', href: '/content/library?type=batches' }]} />
      <Notice message="Automatic picks a date range and schedules everything for you. Manual takes you to the same generator, one day at a time, so you can review and schedule each post yourself." />
      {showAutoGenerate && <AutoGenerateModal organizationId={activeOrganizationId} onClose={() => setShowAutoGenerate(false)} />}

      <div className="mt-6 flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-white p-4 shadow-sm">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={goToPrevMonth}
            className="rounded-full p-2 text-gray-500 transition hover:bg-gray-100"
            aria-label="Previous month"
          >
            ‹
          </button>
          <p className="w-40 text-center font-display text-lg font-semibold text-ink-900">{monthLabel}</p>
          <button
            type="button"
            onClick={goToNextMonth}
            className="rounded-full p-2 text-gray-500 transition hover:bg-gray-100"
            aria-label="Next month"
          >
            ›
          </button>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleClearMonth}
            disabled={currentMonthEntryCount === 0 || clearingMonth}
            className="rounded-lg px-3 py-1.5 text-sm font-medium text-danger-500 transition hover:bg-danger-50 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {clearingMonth ? 'Clearing…' : `Clear month${currentMonthEntryCount ? ` (${currentMonthEntryCount})` : ''}`}
          </button>
          <button
            type="button"
            onClick={goToToday}
            className="rounded-lg px-3 py-1.5 text-sm font-medium text-primary-600 transition hover:bg-primary-50"
          >
            Today
          </button>
        </div>
      </div>

      <div className="mt-4 grid grid-cols-7 gap-2">
        {WEEKDAY_LABELS.map((label) => (
          <p key={label} className="text-center text-sm font-medium text-gray-400">
            {label}
          </p>
        ))}

        {cells.map((cell) => {
          const dayEntries = entriesByDate[cell.dateStr] || [];
          const isToday = cell.dateStr === todayStr;
          return (
            <div
              key={cell.dateStr}
              onDragOver={handleDragOver}
              onDrop={(e) => handleDrop(e, cell.dateStr)}
              className={`group flex min-h-[112px] flex-col rounded-xl p-2 transition ${
                cell.currentMonth ? 'bg-white shadow-sm' : 'bg-gray-50'
              } ${isToday ? 'ring-2 ring-primary-400' : ''}`}
            >
              <div className="flex items-center justify-between">
                <span className={`text-sm font-medium ${cell.currentMonth ? 'text-ink-900' : 'text-gray-300'}`}>
                  {cell.day}
                </span>
                {cell.currentMonth && (
                  <button
                    type="button"
                    onClick={() => setQuickAddDate(cell.dateStr)}
                    className="rounded-full px-1.5 text-gray-400 transition hover:bg-primary-50 hover:text-primary-500 md:text-gray-300 md:opacity-0 md:group-hover:opacity-100"
                    aria-label={`Add entry on ${cell.dateStr}`}
                  >
                    +
                  </button>
                )}
              </div>
              <div className="mt-1 flex flex-1 flex-col gap-1 overflow-y-auto">
                {dayEntries.map((entry) => {
                  const hasRealContent = !!(entry.batchItem?.hook || entry.batchItem?.creative || entry.batchItem?.video || entry.batchItem?.carousel);
                  const state = entryState(entry);
                  return (
                    <div
                      key={entry.id}
                      draggable
                      data-entry-state={state}
                      onDragStart={(e) => handleDragStart(e, entry.id)}
                      onClick={() => setSelectedEntry(entry)}
                      className={`cursor-grab truncate rounded-lg px-2 py-1 text-xs font-medium shadow-sm transition active:cursor-grabbing ${getChipStyle(entry)}`}
                      title={`${ENTRY_STATE_LABEL[state]} · ${entry.platform} ${entry.format}${entry.topic ? ` · ${entry.topic}` : ''}${hasRealContent ? ' - content made' : ' - planned only'}`}
                    >
                      {hasRealContent && <span className="mr-1" title="Content has been made for this day">●</span>}
                      {chipText(entry)}
                    </div>
                  );
                })}
                {(looseByDate[cell.dateStr] || []).map((p) => (
                  <Link
                    key={`post-${p.id}`}
                    href={p.status === 'published' ? '/content/published' : '/content/scheduled'}
                    data-entry-state={p.status} data-loose-post
                    className={`truncate rounded-lg px-2 py-1 text-xs font-medium shadow-sm ${p.status === 'published' ? CHIP_STYLE.published : CHIP_STYLE.scheduled}`}
                    title={`${p.status === 'published' ? 'Published' : 'Scheduled'} · ${p.platform}`}
                  >
                    {p.platform} · {(p.caption || 'Post').slice(0, 40)}{p.status === 'scheduled' ? ` · ${clockOf(p.scheduledAt)}` : ''}
                  </Link>
                ))}
              </div>
            </div>
          );
        })}
      </div>

      <div id="calendar-legend" className="mt-4 flex flex-wrap items-center gap-4 text-sm text-gray-400">
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full border border-dashed border-gray-400" /> Planned (nothing made yet)</span>
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-amber-400" /> Needs your approval</span>
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-primary-400" /> Scheduled (goes out by itself)</span>
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-emerald-400" /> Published</span>
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-danger-500" /> Failed to publish</span>
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-gray-300" /> Rejected</span>
      </div>

      <p className="mt-6 text-sm text-gray-400">
        Every day the AI plans for you (when you generate a plan or a batch) is added here as a <strong>planned</strong> day, so a plan you did not use still shows. Open a day to see what it is, then
        approve it, change it or delete it. Posts you schedule go out by themselves at their time; the calendar shows them once scheduled and again once published.
      </p>

      <QuickAddModal date={quickAddDate} onClose={() => setQuickAddDate(null)} organizationId={activeOrganizationId} />
      <EntryDetailModal
        entry={selectedEntryFresh}
        onClose={() => setSelectedEntry(null)}
        organizationId={activeOrganizationId}
      />
    </AppLayout>
  );
}
