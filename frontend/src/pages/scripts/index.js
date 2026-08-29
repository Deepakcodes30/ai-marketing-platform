import { useState } from 'react';
import { useSelector } from 'react-redux';
import { useGetScriptsQuery, useCreateScriptMutation, useDeleteScriptMutation, useGenerateScriptMutation } from '../../store/api/scriptApi';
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

const SCRIPT_TYPES = [
  { value: 'reels', label: 'Reels' },
  { value: 'tiktok', label: 'TikTok' },
  { value: 'shorts', label: 'Shorts' },
  { value: 'ugc', label: 'UGC' },
  { value: 'founder_video', label: 'Founder video' },
  { value: 'product_demo', label: 'Product demonstration' },
  { value: 'educational', label: 'Educational' },
  { value: 'testimonial', label: 'Testimonial' },
];
const TYPE_LABELS = Object.fromEntries(SCRIPT_TYPES.map((t) => [t.value, t.label]));

function ScriptCard({ script, organizationId }) {
  const [deleteScript, { isLoading: deleting }] = useDeleteScriptMutation();

  return (
    <div className="rounded-2xl bg-white p-5 shadow-sm">
      <div className="flex items-center justify-between">
        <span className="rounded-full bg-primary-50 px-2 py-0.5 text-xs font-medium text-primary-600">
          {TYPE_LABELS[script.scriptType]}
        </span>
        {script.id && (
          <button
            type="button"
            onClick={() => deleteScript({ organizationId, scriptId: script.id })}
            disabled={deleting}
            className="text-xs text-gray-400 hover:text-danger-500"
          >
            Delete
          </button>
        )}
      </div>
      {script.topic && <p className="mt-2 text-xs text-gray-400">{script.topic}</p>}
      {script.hook && (
        <p className="mt-2 text-sm font-medium text-ink-900">&ldquo;{script.hook}&rdquo;</p>
      )}
      {script.linkedHook && (
        <p className="mt-1 text-xs italic text-gray-400">
          Linked to hook: &ldquo;{script.linkedHook.text}&rdquo;
        </p>
      )}
      {script.scenes?.length > 0 && (
        <div className="mt-3 flex flex-col gap-2">
          {script.scenes.map((s, i) => (
            <div key={i} className="rounded-lg bg-gray-50 p-2.5 text-sm">
              {s.duration && <span className="mr-2 text-xs font-medium text-gray-400">{s.duration}</span>}
              {s.visual && <p className="text-gray-700">🎬 {s.visual}</p>}
              {s.voiceover && <p className="text-gray-600">🎙️ {s.voiceover}</p>}
            </div>
          ))}
        </div>
      )}
      {script.cta && <p className="mt-3 text-sm font-medium text-primary-600">CTA: {script.cta}</p>}
      {script.estimatedLength && <p className="mt-1 text-xs text-gray-400">~{script.estimatedLength}</p>}
    </div>
  );
}

export default function ScriptsPage() {
  const { isLoading: authLoading } = useAuthGuard();
  const { isLoading: workspaceLoading } = useWorkspaceGuard();
  const activeOrganizationId = useSelector((state) => state.workspace.activeOrganizationId);

  const [scriptType, setScriptType] = useState('reels');
  const [topic, setTopic] = useState('');
  const [pillarName, setPillarName] = useState('');
  const [hookId, setHookId] = useState('');

  const { data, isLoading: scriptsLoading } = useGetScriptsQuery(activeOrganizationId, { skip: !activeOrganizationId });
  const { data: hooksData } = useGetHooksQuery(activeOrganizationId, { skip: !activeOrganizationId });
  const [generate, { data: generateData, isLoading: generating, error: generateError }] = useGenerateScriptMutation();
  const [createScript, { isLoading: saving, isSuccess: saved, error: saveError }] = useCreateScriptMutation();

  if (authLoading || workspaceLoading || scriptsLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50">
        <Spinner />
      </div>
    );
  }

  const scripts = data?.scripts || [];
  const hooks = hooksData?.hooks || [];
  const preview = generateData?.script;

  const handleGenerate = async (e) => {
    e.preventDefault();
    await generate({
      organizationId: activeOrganizationId,
      scriptType,
      topic,
      pillarName: pillarName || undefined,
      hookId: hookId || undefined,
    });
  };

  const handleSave = async () => {
    if (!preview) return;
    await createScript({
      organizationId: activeOrganizationId,
      scriptType,
      topic,
      pillarName: pillarName || undefined,
      hook: preview.hook,
      hookId: preview.hookId || undefined,
      scenes: preview.scenes,
      cta: preview.cta,
      estimatedLength: preview.estimatedLength,
      source: 'ai_generated',
    });
  };

  return (
    <AppLayout>
      <h1 className="font-display text-2xl font-bold text-ink-900">Script generator</h1>
      <p className="mt-1 text-base text-gray-500">
        One structured script per generation — hook, scene-by-scene breakdown, and CTA.
      </p>

      <div className="mt-8 rounded-2xl bg-white p-6 shadow-sm">
        <form onSubmit={handleGenerate} className="flex flex-col gap-4">
          <div className="flex flex-wrap items-end gap-4">
            <div className="w-56">
              <SelectField
                id="scriptType"
                label="Script type"
                options={SCRIPT_TYPES.map((t) => t.label)}
                value={TYPE_LABELS[scriptType]}
                onChange={(e) => {
                  const match = SCRIPT_TYPES.find((t) => t.label === e.target.value);
                  setScriptType(match?.value || 'reels');
                }}
              />
            </div>
            <div className="flex-1 min-w-[220px]">
              <TextField
                id="topic"
                label="Topic"
                placeholder="e.g. Unboxing the Commuter Backpack"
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
                label="Open with a saved hook (optional)"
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

          <Button type="submit" isLoading={generating} className="w-fit">
            Generate script
          </Button>
        </form>
        <FormError message={generateError?.data?.message} />

        {preview && (
          <div className="mt-5 border-t border-gray-100 pt-4">
            <p className="mb-2 text-sm font-medium text-ink-900">Preview</p>
            <ScriptCard
              script={{ ...preview, scriptType }}
              organizationId={activeOrganizationId}
            />
            {saved && (
              <div className="mt-4">
                <Notice message="Script saved to your library." />
              </div>
            )}
            <FormError message={saveError?.data?.message} />
            <Button type="button" onClick={handleSave} isLoading={saving} className="mt-4 w-fit">
              Save to library
            </Button>
          </div>
        )}
      </div>

      <div className="mt-8">
        <h2 className="mb-3 font-display text-lg font-semibold text-ink-900">Your script library</h2>
        {scripts.length === 0 ? (
          <p className="text-sm text-gray-400">No scripts saved yet — generate one above or add your own.</p>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {scripts.map((script) => (
              <ScriptCard key={script.id} script={script} organizationId={activeOrganizationId} />
            ))}
          </div>
        )}
      </div>
    </AppLayout>
  );
}
