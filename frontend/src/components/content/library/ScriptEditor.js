import { useState } from 'react';
import { useUpdateScriptMutation } from '../../../store/api/scriptApi';
import { scriptEditParts, scriptUpdate, scriptEdited, editScene, removeScene, addScene, MAX_SCENES } from '../../../utils/generated';
import Button from '../../common/Button';
import FormError from '../../common/FormError';

const FIELD = 'block w-full rounded-lg border border-gray-300 px-3 py-2 text-sm text-ink-900 outline-none focus:border-primary-500 focus:ring-2 focus:ring-primary-200';
const LABEL = 'text-xs font-medium text-gray-500';

// Edits a saved script in place: the hook, each scene (what is shown, what is said, how long), the call to action, the estimated length and the topic.
// Saving changes only the script. A video already made from it keeps the wording it was made with.
export default function ScriptEditor({ script, organizationId, onDone }) {
  const [parts, setParts] = useState(() => scriptEditParts(script));
  const [error, setError] = useState('');
  const [update, { isLoading }] = useUpdateScriptMutation();
  const set = (patch) => setParts((p) => ({ ...p, ...patch }));
  const changed = scriptEdited(script, parts);

  const save = async () => {
    setError('');
    const res = await update({ organizationId, scriptId: script.id, ...scriptUpdate(parts) });
    if (res.error) { setError(res.error.data?.message || 'Could not save the script. Please try again.'); return; }
    onDone(true);
  };

  return (
    <div className="mt-3 flex flex-col gap-3" id={`script-editor-${script.id}`}>
      <div><label htmlFor={`se-topic-${script.id}`} className={LABEL}>Topic</label><input id={`se-topic-${script.id}`} value={parts.topic} maxLength={200} onChange={(e) => set({ topic: e.target.value })} className={FIELD} /></div>
      <div><label htmlFor={`se-hook-${script.id}`} className={LABEL}>Hook</label><textarea id={`se-hook-${script.id}`} rows={2} value={parts.hook} maxLength={500} onChange={(e) => set({ hook: e.target.value })} className={FIELD} /></div>
      <div>
        <p className={LABEL}>Scenes</p>
        <ol className="mt-1 flex flex-col gap-2">
          {parts.scenes.map((s, i) => (
            <li key={i} data-scene={i} className="rounded-lg bg-gray-50 p-2">
              <div className="flex items-center justify-between"><span className="text-xs text-gray-400">Scene {i + 1}</span>
                <button type="button" aria-label={`Remove scene ${i + 1}`} onClick={() => set({ scenes: removeScene(parts.scenes, i) })} className="text-xs text-gray-400 hover:text-danger-500">Remove</button></div>
              <textarea aria-label={`Scene ${i + 1} visual`} placeholder="What is shown" rows={2} value={s.visual} maxLength={500} onChange={(e) => set({ scenes: editScene(parts.scenes, i, { visual: e.target.value }) })} className={`${FIELD} mt-1`} />
              <textarea aria-label={`Scene ${i + 1} voiceover`} placeholder="What is said" rows={2} value={s.voiceover} maxLength={500} onChange={(e) => set({ scenes: editScene(parts.scenes, i, { voiceover: e.target.value }) })} className={`${FIELD} mt-1`} />
              <input aria-label={`Scene ${i + 1} duration`} placeholder="How long, e.g. 3s" value={s.duration} maxLength={50} onChange={(e) => set({ scenes: editScene(parts.scenes, i, { duration: e.target.value }) })} className={`${FIELD} mt-1 w-40`} />
            </li>
          ))}
        </ol>
        {parts.scenes.length < MAX_SCENES
          ? <button type="button" onClick={() => set({ scenes: addScene(parts.scenes) })} className="mt-2 text-xs font-medium text-primary-600 hover:underline">+ Add a scene</button>
          : <p className="mt-2 text-xs text-gray-400">A script can have up to {MAX_SCENES} scenes.</p>}
      </div>
      <div><label htmlFor={`se-cta-${script.id}`} className={LABEL}>Call to action</label><input id={`se-cta-${script.id}`} value={parts.cta} maxLength={200} onChange={(e) => set({ cta: e.target.value })} className={FIELD} /></div>
      <div><label htmlFor={`se-length-${script.id}`} className={LABEL}>Estimated length</label><input id={`se-length-${script.id}`} value={parts.estimatedLength} maxLength={50} placeholder="e.g. 30 seconds" onChange={(e) => set({ estimatedLength: e.target.value })} className={`${FIELD} w-48`} /></div>
      <p className="text-xs text-gray-400">A video already made from this script keeps the wording it was made with.</p>
      <FormError message={error} />
      <div className="flex items-center gap-3">
        <Button type="button" onClick={save} isLoading={isLoading} disabled={!changed} className="text-xs">Save changes</Button>
        <button type="button" onClick={() => onDone(false)} className="text-xs text-gray-500 hover:text-gray-700">Cancel</button>
      </div>
    </div>
  );
}
