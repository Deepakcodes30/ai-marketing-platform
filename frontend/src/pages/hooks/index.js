import { useState } from 'react';
import { useSelector } from 'react-redux';
import {
  useGetHooksQuery,
  useUpdateHookMutation,
  useDeleteHookMutation,
  useGenerateHooksMutation,
  useBulkCreateHooksMutation,
} from '../../store/api/hookApi';
import AppLayout from '../../components/layout/AppLayout';
import TextField from '../../components/common/TextField';
import Button from '../../components/common/Button';
import FormError from '../../components/common/FormError';
import Notice from '../../components/common/Notice';
import Spinner from '../../components/common/Spinner';
import { useAuthGuard } from '../../hooks/useAuthGuard';
import { useWorkspaceGuard } from '../../hooks/useWorkspaceGuard';

const HOOK_TYPE_LABELS = {
  curiosity: 'Curiosity',
  pain: 'Pain',
  desire: 'Desire',
  contrarian: 'Contrarian',
  story: 'Story',
  problem: 'Problem',
  benefit: 'Benefit',
  social_proof: 'Social proof',
  fear: 'Fear',
  education: 'Education',
};

function HookRow({ hook, organizationId }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(hook.text);
  const [updateHook, { isLoading: saving }] = useUpdateHookMutation();
  const [deleteHook, { isLoading: deleting }] = useDeleteHookMutation();

  const handleSave = async () => {
    await updateHook({ organizationId, hookId: hook.id, text });
    setEditing(false);
  };

  return (
    <div className="flex items-start justify-between gap-3 rounded-lg bg-gray-50 p-3">
      {editing ? (
        <div className="flex-1">
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={2}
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
        <p className="flex-1 text-sm text-gray-700">{hook.text}</p>
      )}
      {!editing && (
        <div className="flex shrink-0 items-center gap-2">
          <button type="button" onClick={() => setEditing(true)} className="text-xs text-gray-400 hover:text-primary-600">
            Edit
          </button>
          <button
            type="button"
            onClick={() => deleteHook({ organizationId, hookId: hook.id })}
            disabled={deleting}
            className="text-xs text-gray-400 hover:text-danger-500"
          >
            Delete
          </button>
        </div>
      )}
    </div>
  );
}

export default function HooksPage() {
  const { isLoading: authLoading } = useAuthGuard();
  const { isLoading: workspaceLoading } = useWorkspaceGuard();
  const activeOrganizationId = useSelector((state) => state.workspace.activeOrganizationId);

  const [topic, setTopic] = useState('');
  const [pillarName, setPillarName] = useState('');
  const [selectedIndexes, setSelectedIndexes] = useState([]);

  const { data, isLoading: hooksLoading } = useGetHooksQuery(activeOrganizationId, { skip: !activeOrganizationId });
  const [generate, { data: generateData, isLoading: generating, error: generateError }] = useGenerateHooksMutation();
  const [bulkCreate, { isLoading: creating, isSuccess: created, error: createError }] = useBulkCreateHooksMutation();

  if (authLoading || workspaceLoading || hooksLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50">
        <Spinner />
      </div>
    );
  }

  const hooks = data?.hooks || [];
  const generatedHooks = generateData?.hooks || [];

  const handleGenerate = async (e) => {
    e.preventDefault();
    setSelectedIndexes([]);
    await generate({ organizationId: activeOrganizationId, topic, pillarName: pillarName || undefined });
  };

  const toggle = (index) => {
    setSelectedIndexes((prev) => (prev.includes(index) ? prev.filter((i) => i !== index) : [...prev, index]));
  };

  const handleAdd = async () => {
    const selected = selectedIndexes.map((i) => ({
      hookType: generatedHooks[i].type,
      text: generatedHooks[i].text,
      topic,
      pillarName: pillarName || undefined,
    }));
    if (selected.length === 0) return;
    await bulkCreate({ organizationId: activeOrganizationId, hooks: selected });
  };

  return (
    <AppLayout>
      <h1 className="font-display text-2xl font-bold text-ink-900">Hook generator</h1>
      <p className="mt-1 text-base text-gray-500">
        Generates one hook per type (10 total), following your brand voice where one exists.
      </p>

      <div className="mt-8 rounded-2xl bg-white p-6 shadow-sm">
        <form onSubmit={handleGenerate} className="flex flex-wrap items-end gap-4">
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
          <Button type="submit" isLoading={generating} className="mb-0.5">
            Generate hooks
          </Button>
        </form>
        <FormError message={generateError?.data?.message} />

        {generatedHooks.length > 0 && (
          <div className="mt-5 border-t border-gray-100 pt-4">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {generatedHooks.map((h, index) => (
                <label key={index} className="flex items-start gap-3 rounded-lg bg-gray-50 p-3">
                  <input type="checkbox" className="mt-0.5" checked={selectedIndexes.includes(index)} onChange={() => toggle(index)} />
                  <span className="text-sm">
                    <span className="font-medium text-primary-600">{HOOK_TYPE_LABELS[h.type] || h.type}</span>
                    <span className="block text-gray-700">{h.text}</span>
                  </span>
                </label>
              ))}
            </div>
            {created && (
              <div className="mt-4">
                <Notice message="Hooks added to your library." />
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
        <h2 className="mb-3 font-display text-lg font-semibold text-ink-900">Your hook library</h2>
        {hooks.length === 0 ? (
          <p className="text-sm text-gray-400">No hooks saved yet — generate some above or add your own.</p>
        ) : (
          <div className="flex flex-col gap-2">
            {hooks.map((hook) => (
              <div key={hook.id} className="rounded-2xl bg-white p-3 shadow-sm">
                <p className="mb-1.5 text-xs font-medium text-primary-600">
                  {HOOK_TYPE_LABELS[hook.hookType] || hook.hookType}
                  {hook.topic && <span className="text-gray-400"> · {hook.topic}</span>}
                </p>
                <HookRow hook={hook} organizationId={activeOrganizationId} />
              </div>
            ))}
          </div>
        )}
      </div>
    </AppLayout>
  );
}
