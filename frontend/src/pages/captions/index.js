import { useState } from 'react';
import { useSelector } from 'react-redux';
import {
  useGetCaptionsQuery,
  useUpdateCaptionMutation,
  useDeleteCaptionMutation,
  useGenerateCaptionsMutation,
  useBulkCreateCaptionsMutation,
} from '../../store/api/captionApi';
import { useGetHooksQuery } from '../../store/api/hookApi';
import AppLayout from '../../components/layout/AppLayout';
import TextField from '../../components/common/TextField';
import SelectField from '../../components/common/SelectField';
import Button from '../../components/common/Button';
import FormError from '../../components/common/FormError';
import Notice from '../../components/common/Notice';
import Spinner from '../../components/common/Spinner';
import { useAuthGuard } from '../../hooks/useAuthGuard';
import { useWorkspaceGuard } from '../../hooks/useWorkspaceGuard';

const PLATFORMS = [
  { value: 'instagram', label: 'Instagram' },
  { value: 'facebook', label: 'Facebook' },
  { value: 'linkedin', label: 'LinkedIn' },
  { value: 'tiktok', label: 'TikTok' },
  { value: 'youtube', label: 'YouTube' },
];
const PLATFORM_LABELS = Object.fromEntries(PLATFORMS.map((p) => [p.value, p.label]));

function CaptionRow({ caption, organizationId }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(caption.text);
  const [updateCaption, { isLoading: saving }] = useUpdateCaptionMutation();
  const [deleteCaption, { isLoading: deleting }] = useDeleteCaptionMutation();

  const handleSave = async () => {
    await updateCaption({ organizationId, captionId: caption.id, text });
    setEditing(false);
  };

  return (
    <div className="rounded-2xl bg-white p-4 shadow-sm">
      <div className="mb-1.5 flex items-center justify-between">
        <span className="rounded-full bg-primary-50 px-2 py-0.5 text-xs font-medium text-primary-600">
          {PLATFORM_LABELS[caption.platform]}
        </span>
        {!editing && (
          <div className="flex gap-2">
            <button type="button" onClick={() => setEditing(true)} className="text-xs text-gray-400 hover:text-primary-600">
              Edit
            </button>
            <button
              type="button"
              onClick={() => deleteCaption({ organizationId, captionId: caption.id })}
              disabled={deleting}
              className="text-xs text-gray-400 hover:text-danger-500"
            >
              Delete
            </button>
          </div>
        )}
      </div>
      {caption.topic && <p className="mb-1 text-xs text-gray-400">{caption.topic}</p>}
      {caption.hook && (
        <p className="mb-1.5 text-xs italic text-gray-400">Built from hook: &ldquo;{caption.hook.text}&rdquo;</p>
      )}
      {editing ? (
        <div>
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={4}
            className="w-full rounded-md border border-gray-300 p-2 text-sm outline-none focus:ring-2 focus:ring-primary-400"
          />
          <div className="mt-1 flex gap-2">
            <Button type="button" onClick={handleSave} isLoading={saving} className="text-xs">
              Save
            </Button>
            <button type="button" onClick={() => setEditing(false)} className="text-xs text-gray-400 hover:text-gray-600">
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <p className="whitespace-pre-wrap text-sm text-gray-700">{caption.text}</p>
      )}
      {caption.hashtags?.length > 0 && <p className="mt-2 text-xs text-gray-400">{caption.hashtags.join(' ')}</p>}
    </div>
  );
}

export default function CaptionsPage() {
  const { isLoading: authLoading } = useAuthGuard();
  const { isLoading: workspaceLoading } = useWorkspaceGuard();
  const activeOrganizationId = useSelector((state) => state.workspace.activeOrganizationId);

  const [topic, setTopic] = useState('');
  const [pillarName, setPillarName] = useState('');
  const [hookId, setHookId] = useState('');
  const [selectedPlatforms, setSelectedPlatforms] = useState(PLATFORMS.map((p) => p.value));
  const [selectedIndexes, setSelectedIndexes] = useState([]);

  const { data, isLoading: captionsLoading } = useGetCaptionsQuery(activeOrganizationId, {
    skip: !activeOrganizationId,
  });
  const { data: hooksData } = useGetHooksQuery(activeOrganizationId, { skip: !activeOrganizationId });
  const [generate, { data: generateData, isLoading: generating, error: generateError }] = useGenerateCaptionsMutation();
  const [bulkCreate, { isLoading: creating, isSuccess: created, error: createError }] = useBulkCreateCaptionsMutation();

  if (authLoading || workspaceLoading || captionsLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50">
        <Spinner />
      </div>
    );
  }

  const captions = data?.captions || [];
  const hooks = hooksData?.hooks || [];
  const generatedCaptions = generateData?.captions || [];

  const togglePlatform = (value) => {
    setSelectedPlatforms((prev) => (prev.includes(value) ? prev.filter((p) => p !== value) : [...prev, value]));
  };

  const handleGenerate = async (e) => {
    e.preventDefault();
    setSelectedIndexes([]);
    await generate({
      organizationId: activeOrganizationId,
      topic,
      pillarName: pillarName || undefined,
      hookId: hookId || undefined,
      platforms: selectedPlatforms,
    });
  };

  const toggleGenerated = (index) => {
    setSelectedIndexes((prev) => (prev.includes(index) ? prev.filter((i) => i !== index) : [...prev, index]));
  };

  const handleAdd = async () => {
    const selected = selectedIndexes.map((i) => ({
      platform: generatedCaptions[i].platform,
      text: generatedCaptions[i].text,
      hashtags: generatedCaptions[i].hashtags || [],
      topic,
      pillarName: pillarName || undefined,
      hookId: generatedCaptions[i].hookId || undefined,
    }));
    if (selected.length === 0) return;
    await bulkCreate({ organizationId: activeOrganizationId, captions: selected });
  };

  return (
    <AppLayout>
      <h1 className="font-display text-2xl font-bold text-ink-900">Social captions</h1>
      <p className="mt-1 text-base text-gray-500">
        Generates platform-native captions from one topic, following your brand voice where one exists.
      </p>

      <div className="mt-8 rounded-2xl bg-white p-6 shadow-sm">
        <form onSubmit={handleGenerate} className="flex flex-col gap-4">
          <div className="flex flex-wrap items-end gap-4">
            <div className="flex-1 min-w-[240px]">
              <TextField
                id="topic"
                label="Topic"
                placeholder="e.g. Our new water-resistant fabric"
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                required
              />
            </div>
            <div className="w-48">
              <TextField id="pillarName" label="Pillar (optional)" value={pillarName} onChange={(e) => setPillarName(e.target.value)} />
            </div>
          </div>

          {hooks.length > 0 && (
            <div className="w-full sm:w-72">
              <SelectField
                id="hookId"
                label="Build around a saved hook (optional)"
                options={['None', ...hooks.map((h) => h.text.slice(0, 40))]}
                value={hookId ? hooks.find((h) => String(h.id) === hookId)?.text.slice(0, 40) : 'None'}
                onChange={(e) => {
                  if (e.target.value === 'None') {
                    setHookId('');
                  } else {
                    const match = hooks.find((h) => h.text.slice(0, 40) === e.target.value);
                    setHookId(match ? String(match.id) : '');
                  }
                }}
              />
            </div>
          )}

          <div>
            <p className="mb-1.5 text-sm font-medium text-gray-700">Platforms</p>
            <div className="flex flex-wrap gap-2">
              {PLATFORMS.map((p) => (
                <button
                  key={p.value}
                  type="button"
                  onClick={() => togglePlatform(p.value)}
                  className={`rounded-full px-3 py-1.5 text-sm font-medium transition ${
                    selectedPlatforms.includes(p.value)
                      ? 'bg-primary-500 text-white'
                      : 'bg-gray-100 text-gray-500 hover:bg-gray-200'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          <Button type="submit" isLoading={generating} disabled={selectedPlatforms.length === 0} className="w-fit">
            Generate captions
          </Button>
        </form>
        <FormError message={generateError?.data?.message} />

        {generatedCaptions.length > 0 && (
          <div className="mt-5 border-t border-gray-100 pt-4">
            <div className="flex flex-col gap-2">
              {generatedCaptions.map((c, index) => (
                <label key={index} className="flex items-start gap-3 rounded-lg bg-gray-50 p-3">
                  <input type="checkbox" className="mt-0.5" checked={selectedIndexes.includes(index)} onChange={() => toggleGenerated(index)} />
                  <span className="text-sm">
                    <span className="font-medium text-primary-600">{PLATFORM_LABELS[c.platform]}</span>
                    <span className="block whitespace-pre-wrap text-gray-700">{c.text}</span>
                    {c.hashtags?.length > 0 && <span className="block text-xs text-gray-400">{c.hashtags.join(' ')}</span>}
                  </span>
                </label>
              ))}
            </div>
            {created && (
              <div className="mt-4">
                <Notice message="Captions added to your library." />
              </div>
            )}
            <FormError message={createError?.data?.message} />
            <Button type="button" onClick={handleAdd} isLoading={creating} disabled={selectedIndexes.length === 0} className="mt-4 w-fit">
              Add selected ({selectedIndexes.length})
            </Button>
          </div>
        )}
      </div>

      <div className="mt-8">
        <h2 className="mb-3 font-display text-lg font-semibold text-ink-900">Your caption library</h2>
        {captions.length === 0 ? (
          <p className="text-sm text-gray-400">No captions saved yet — generate some above or add your own.</p>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {captions.map((caption) => (
              <CaptionRow key={caption.id} caption={caption} organizationId={activeOrganizationId} />
            ))}
          </div>
        )}
      </div>
    </AppLayout>
  );
}
