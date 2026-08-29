import { useState, useMemo } from 'react';
import { useSelector } from 'react-redux';
import {
  useGetCalendarEntriesQuery,
  useCreateCalendarEntryMutation,
  useUpdateCalendarEntryMutation,
  useDeleteCalendarEntryMutation,
  useGenerateCalendarEntriesMutation,
  useBulkCreateCalendarEntriesMutation,
  useDuplicateCalendarEntryMutation,
  useRegenerateCalendarEntryMutation,
} from '../../store/api/calendarEntryApi';
import AppLayout from '../../components/layout/AppLayout';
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

const WEEKDAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const STATUS_OPTIONS = ['planned', 'published', 'skipped'];

const pad = (n) => String(n).padStart(2, '0');
const toDateStr = (year, month, day) => `${year}-${pad(month + 1)}-${pad(day)}`;

// Chip color reflects approval status first (rejected always shows greyed
// out regardless of publish status, pending shows amber as a "needs review"
// signal), then publish status for anything already approved.
function getChipStyle(entry) {
  if (entry.approvalStatus === 'rejected') return 'bg-gray-100 text-gray-400 line-through';
  if (entry.approvalStatus === 'pending') return 'bg-amber-50 text-amber-700';
  if (entry.status === 'published') return 'bg-emerald-50 text-emerald-700';
  return 'bg-primary-50 text-primary-700';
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
  const [form, setForm] = useState({ platform: '', format: '', pillarName: '', topic: '', objective: '', hook: '', cta: '', contentConcept: '' });
  const [createEntry, { isLoading, error }] = useCreateCalendarEntryMutation();

  const handleChange = (e) => setForm({ ...form, [e.target.name]: e.target.value });

  const handleSubmit = async (e) => {
    e.preventDefault();
    try {
      await createEntry({ organizationId, scheduledDate: date, ...form }).unwrap();
      onClose();
    } catch {
      // surfaced via error
    }
  };

  return (
    <Modal isOpen={!!date} onClose={onClose} title={`Add to ${date || ''}`}>
      <form onSubmit={handleSubmit} className="flex flex-col gap-3">
        <FormError message={error?.data?.message} />
        <TextField id="platform" label="Platform" placeholder="e.g. Instagram" value={form.platform} onChange={handleChange} required />
        <TextField id="format" label="Format" placeholder="e.g. Reel" value={form.format} onChange={handleChange} required />
        <TextField id="pillarName" label="Pillar (optional)" value={form.pillarName} onChange={handleChange} />
        <TextField id="topic" label="Topic" value={form.topic} onChange={handleChange} />
        <TextField id="objective" label="Objective" placeholder="e.g. Build trust" value={form.objective} onChange={handleChange} />
        <TextField id="hook" label="Hook" value={form.hook} onChange={handleChange} />
        <TextField id="cta" label="CTA" placeholder="e.g. Shop now" value={form.cta} onChange={handleChange} />
        <TextArea id="contentConcept" label="Content concept" rows={2} value={form.contentConcept} onChange={handleChange} />
        <Button type="submit" isLoading={isLoading} className="w-fit">
          Add entry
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
    <Modal isOpen={!!entry} onClose={onClose} title={`${entry.platform} · ${entry.format}`}>
      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <p className="text-sm text-gray-400">
            {entry.scheduledDate}
            {entry.pillarName && ` · ${entry.pillarName}`}
          </p>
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

function GenerateModal({ isOpen, onClose, organizationId }) {
  const [startDate, setStartDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [days, setDays] = useState(14);
  const [selectedIndexes, setSelectedIndexes] = useState([]);

  const [generate, { data: generateData, isLoading: generating, error: generateError }] =
    useGenerateCalendarEntriesMutation();
  const [bulkCreate, { isLoading: creating, isSuccess: created, error: createError }] =
    useBulkCreateCalendarEntriesMutation();

  const entries = generateData?.entries || [];

  const handleGenerate = async (e) => {
    e.preventDefault();
    setSelectedIndexes([]);
    await generate({ organizationId, startDate, days: Number(days) });
  };

  const toggle = (index) => {
    setSelectedIndexes((prev) => (prev.includes(index) ? prev.filter((i) => i !== index) : [...prev, index]));
  };

  const handleAdd = async () => {
    const selected = selectedIndexes.map((i) => {
      const e = entries[i];
      return {
        scheduledDate: e.date,
        pillarName: e.pillar,
        platform: e.platform,
        format: e.format,
        topic: e.topic,
        objective: e.objective,
        hook: e.hook,
        cta: e.cta,
        contentConcept: e.contentConcept,
        hashtags: e.hashtags || [],
        bestTime: e.bestTime,
      };
    });
    if (selected.length === 0) return;
    await bulkCreate({ organizationId, entries: selected });
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Generate calendar with AI">
      <p className="mb-4 text-sm text-gray-400">
        Follows your latest content strategy and pillars, where they exist. Up to 20 entries per run.
      </p>
      <form onSubmit={handleGenerate} className="flex flex-wrap items-end gap-4">
        <div className="w-40">
          <TextField id="startDate" type="date" label="Start date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
        </div>
        <div className="w-24">
          <TextField id="days" type="number" label="Days" value={days} onChange={(e) => setDays(e.target.value)} />
        </div>
        <Button type="submit" isLoading={generating} className="mb-0.5">
          Generate
        </Button>
      </form>
      <FormError message={generateError?.data?.message} />

      {entries.length > 0 && (
        <div className="mt-5 border-t border-gray-100 pt-4">
          <div className="flex max-h-72 flex-col gap-2 overflow-y-auto">
            {entries.map((e, index) => (
              <label key={index} className="flex items-start gap-3 rounded-xl bg-gray-50 p-3 shadow-sm">
                <input type="checkbox" className="mt-0.5" checked={selectedIndexes.includes(index)} onChange={() => toggle(index)} />
                <span className="text-sm">
                  <span className="font-medium text-ink-900">{e.date}</span> — {e.platform} · {e.format} · {e.pillar}
                  {e.hook && <span className="block text-xs text-gray-500">Hook: {e.hook}</span>}
                  {e.topic && <span className="block text-xs text-gray-500">Topic: {e.topic}</span>}
                </span>
              </label>
            ))}
          </div>
          {created && (
            <div className="mt-4">
              <Notice message="Entries added to calendar — pending your review (Approve/Reject)." />
            </div>
          )}
          <FormError message={createError?.data?.message} />
          <Button type="button" onClick={handleAdd} isLoading={creating} disabled={selectedIndexes.length === 0} className="mt-4 w-fit">
            Add selected ({selectedIndexes.length})
          </Button>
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
  const [showGenerateModal, setShowGenerateModal] = useState(false);

  const { data, isLoading: entriesLoading } = useGetCalendarEntriesQuery(activeOrganizationId, {
    skip: !activeOrganizationId,
  });
  const [updateEntry] = useUpdateCalendarEntryMutation();

  const entries = useMemo(() => data?.entries || [], [data]);
  const entriesByDate = useMemo(() => {
    const map = {};
    entries.forEach((e) => {
      if (!map[e.scheduledDate]) map[e.scheduledDate] = [];
      map[e.scheduledDate].push(e);
    });
    return map;
  }, [entries]);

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
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-ink-900">Content calendar</h1>
          <p className="mt-1 text-base text-gray-500">Drag any entry to a different day to reschedule it.</p>
        </div>
        <Button type="button" onClick={() => setShowGenerateModal(true)}>
          Generate with AI
        </Button>
      </div>

      <div className="mt-6 flex items-center justify-between rounded-2xl bg-white p-4 shadow-sm">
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
        <button
          type="button"
          onClick={goToToday}
          className="rounded-lg px-3 py-1.5 text-sm font-medium text-primary-600 transition hover:bg-primary-50"
        >
          Today
        </button>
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
                    className="rounded-full px-1.5 text-gray-300 opacity-0 transition hover:bg-primary-50 hover:text-primary-500 group-hover:opacity-100"
                    aria-label={`Add entry on ${cell.dateStr}`}
                  >
                    +
                  </button>
                )}
              </div>
              <div className="mt-1 flex flex-1 flex-col gap-1 overflow-y-auto">
                {dayEntries.map((entry) => (
                  <div
                    key={entry.id}
                    draggable
                    onDragStart={(e) => handleDragStart(e, entry.id)}
                    onClick={() => setSelectedEntry(entry)}
                    className={`cursor-grab truncate rounded-lg px-2 py-1 text-xs font-medium shadow-sm transition active:cursor-grabbing ${getChipStyle(entry)}`}
                    title={`${entry.platform} · ${entry.format}`}
                  >
                    {entry.platform} · {entry.format}
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-4 text-sm text-gray-400">
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-amber-400" /> Pending review
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-primary-400" /> Approved / planned
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" /> Published
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-gray-300" /> Rejected
        </span>
      </div>

      <p className="mt-6 text-sm text-gray-400">
        Statuses update as you actually publish — there&apos;s no automatic publishing or
        performance-based adjustment yet, since no social accounts are connected.
      </p>

      <QuickAddModal date={quickAddDate} onClose={() => setQuickAddDate(null)} organizationId={activeOrganizationId} />
      <EntryDetailModal
        entry={selectedEntryFresh}
        onClose={() => setSelectedEntry(null)}
        organizationId={activeOrganizationId}
      />
      <GenerateModal isOpen={showGenerateModal} onClose={() => setShowGenerateModal(false)} organizationId={activeOrganizationId} />
    </AppLayout>
  );
}
