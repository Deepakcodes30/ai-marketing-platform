// The Brand voice view of Settings > Brand & Business. Made to take under a minute: the platform writes a first draft from the business information, and the person
// only checks it. Three things are asked of them (tone, what never to say, and optionally posts they like); everything else is written by the AI and tucked into "Fine-tune".
import { useState, useEffect } from 'react';
import { useSelector } from 'react-redux';
import {
  useGetBrandVoiceQuery, useUpsertBrandVoiceMutation, useGenerateBrandVoiceMutation,
  useGetVoiceSuggestionsQuery, useApplyVoiceSuggestionMutation, useDismissVoiceSuggestionMutation,
} from '../../../store/api/brandVoiceApi';
import { TONES, MAX_TONES, NEVER_MAX, SAMPLES_MAX, voiceState, toggleTone, formFromProfile, saveBody, samplesReady } from '../../../utils/brandVoice';
import PanelHeader from '../../common/PanelHeader';
import TagInput from '../../common/TagInput';
import TextArea from '../../common/TextArea';
import Button from '../../common/Button';
import Advanced from '../../common/Advanced';
import FormError from '../../common/FormError';
import Notice from '../../common/Notice';
import Spinner from '../../common/Spinner';
import CreditCost from '../../common/CreditCost';

const emptyForm = formFromProfile(null);

export default function BrandVoicePanel() {
  const activeOrganizationId = useSelector((state) => state.workspace.activeOrganizationId);
  const [form, setForm] = useState(emptyForm);
  const [justSaved, setJustSaved] = useState('');

  const { data, isLoading: voiceLoading } = useGetBrandVoiceQuery(activeOrganizationId, { skip: !activeOrganizationId });
  const profile = data?.profile;
  const state = voiceState(profile);
  const { data: sugData } = useGetVoiceSuggestionsQuery(activeOrganizationId, { skip: !activeOrganizationId || !profile });
  const [upsertVoice, { isLoading: saving, error: saveError }] = useUpsertBrandVoiceMutation();
  const [generateVoice, { isLoading: generating, error: generateError }] = useGenerateBrandVoiceMutation();
  const [applySuggestion, { isLoading: applying }] = useApplyVoiceSuggestionMutation();
  const [dismissSuggestion, { isLoading: dismissing }] = useDismissVoiceSuggestionMutation();

  useEffect(() => { if (profile) setForm(formFromProfile(profile)); }, [profile]);

  if (voiceLoading) return <div className="flex justify-center py-12"><Spinner /></div>;

  const set = (field, val) => { setJustSaved(''); setForm((f) => ({ ...f, [field]: val })); };
  const handleText = (e) => set(e.target.name, e.target.value);

  const handleSave = async (e) => {
    if (e && e.preventDefault) e.preventDefault();
    const res = await upsertVoice({ organizationId: activeOrganizationId, ...saveBody(form, profile) });
    if (!res.error) setJustSaved(state === 'draft' ? 'Approved. The AI will write in this voice.' : 'Brand voice saved.');
  };

  // "Create" and "learn from these" both write the AI-owned parts again; the server keeps the tones and the never-say list the person set.
  const handleGenerate = async (withSamples) => {
    setJustSaved('');
    const res = await generateVoice(withSamples ? { organizationId: activeOrganizationId, voiceSamples: form.voiceSamples } : { organizationId: activeOrganizationId });
    if (!res.error) setJustSaved(withSamples ? 'Done. The AI-written parts now follow the style of your posts.' : 'Your brand voice is ready. Have a look and adjust anything.');
  };

  const suggestions = sugData?.suggestions || [];
  const busy = saving || generating;

  if (state === 'none') {
    return (
      <>
        <PanelHeader title="Brand voice" description="How your brand sounds. The AI follows it whenever it writes for you." />
        <FormError message={generateError?.data?.message} />
        <div id="voice-empty" className="mt-4 rounded-2xl bg-white p-6 text-center shadow-sm">
          <h3 className="font-display text-base font-semibold text-ink-900">Let the AI write your brand voice</h3>
          <p className="mx-auto mt-1.5 max-w-md text-sm text-gray-500">We use what you have told us about your business. It takes a few seconds, and you can change anything afterwards.</p>
          <Button id="create-voice" type="button" onClick={() => handleGenerate(false)} isLoading={generating} className="mt-4">Create my brand voice</Button>
          <p className="mt-1.5"><CreditCost action="brand_voice" /></p>
        </div>
      </>
    );
  }

  return (
    <>
      <PanelHeader title="Brand voice" description="How your brand sounds. The AI follows it whenever it writes for you." />
      <FormError message={generateError?.data?.message} />

      {state === 'draft' && (
        <div id="voice-draft" className="mt-4 flex flex-col gap-3 rounded-2xl border border-primary-100 bg-primary-50 p-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-primary-800">We drafted this from your business information. Check that it sounds like you, change anything you like, then approve it.</p>
          <Button id="approve-voice" type="button" onClick={handleSave} isLoading={saving} className="w-full shrink-0 sm:w-auto">Looks good</Button>
        </div>
      )}

      {suggestions.length > 0 && (
        <div id="voice-suggestions" className="mt-4 flex flex-col gap-2 rounded-2xl bg-white p-4 shadow-sm">
          <h3 className="text-sm font-semibold text-ink-900">Suggested from your results</h3>
          {suggestions.map((s) => (
            <div key={s.learningId} data-suggestion className="flex flex-col gap-2 rounded-xl border border-gray-100 p-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="text-sm font-medium text-ink-900">{s.title}</p>
                <p className="text-xs text-gray-500">{s.evidence}</p>
              </div>
              <div className="flex shrink-0 gap-2">
                <button type="button" data-suggestion-add disabled={applying || dismissing} onClick={() => applySuggestion({ organizationId: activeOrganizationId, learningId: s.learningId })} className="rounded-lg bg-primary-500 px-3 py-1.5 text-sm font-medium text-white hover:bg-primary-600 disabled:opacity-50">Add to my voice</button>
                <button type="button" data-suggestion-skip disabled={applying || dismissing} onClick={() => dismissSuggestion({ organizationId: activeOrganizationId, learningId: s.learningId })} className="rounded-lg border border-gray-200 px-3 py-1.5 text-sm font-medium text-gray-700 hover:border-gray-300 disabled:opacity-50">Not now</button>
              </div>
            </div>
          ))}
        </div>
      )}

      <form onSubmit={handleSave} className="mt-4 flex flex-col gap-6 rounded-2xl bg-white p-4 shadow-sm sm:p-6">
        <FormError message={saveError?.data?.message} />
        {justSaved && <Notice message={justSaved} />}

        <fieldset id="voice-tones" className="flex flex-col gap-2">
          <legend className="text-sm font-medium text-gray-700">Tone <span className="font-normal text-gray-400">(pick up to {MAX_TONES})</span></legend>
          <div className="flex flex-wrap gap-2">
            {TONES.map((t) => {
              const on = form.tones.includes(t);
              const full = !on && form.tones.length >= MAX_TONES;
              return (
                <button key={t} type="button" data-tone={t} aria-pressed={on} disabled={full} onClick={() => set('tones', toggleTone(form.tones, t))}
                  className={`rounded-full border px-3.5 py-1.5 text-sm font-medium transition ${on ? 'border-primary-500 bg-primary-500 text-white' : 'border-gray-200 bg-white text-gray-700 hover:border-gray-300'} ${full ? 'cursor-not-allowed opacity-40' : ''}`}>
                  {t}
                </button>
              );
            })}
          </div>
        </fieldset>

        <div id="voice-never">
          <TagInput label="Never say" value={form.never} onChange={(v) => set('never', v)} maxTags={NEVER_MAX} placeholder="A word, phrase or promise to avoid" />
        </div>

        <div id="voice-samples" className="flex flex-col gap-2">
          <TextArea id="voiceSamples" label="Sounds like us (optional)" rows={5} maxLength={SAMPLES_MAX} placeholder="Paste 2–3 posts you like, yours or anyone's. The AI learns the style from them." value={form.voiceSamples} onChange={handleText} />
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" id="learn-style" disabled={!samplesReady(form.voiceSamples) || busy} onClick={() => handleGenerate(true)} className="inline-flex items-center rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-sm font-medium text-gray-700 hover:border-gray-300 disabled:opacity-50">
              {generating ? 'Learning…' : 'Learn my style from these'}
            </button>
            <CreditCost action="brand_voice" />
            <p className="text-xs text-gray-400">Rewrites the AI-written parts. Your tones and never-say list stay.</p>
          </div>
        </div>

        <Advanced id="voice-finetune" label="Fine-tune (written by the AI)">
          <div className="mt-4 flex flex-col gap-5">
            <TagInput label="Words to use" value={form.wordsToUse} onChange={(v) => set('wordsToUse', v)} placeholder="Add a word or phrase" />
            <TextArea id="sentenceStyle" label="Sentence style" rows={2} placeholder="e.g. Short, punchy sentences. Second person." value={form.sentenceStyle} onChange={handleText} />
            <TextArea id="emotionalTone" label="Emotional tone" rows={2} placeholder="e.g. Warm, confident, occasionally playful." value={form.emotionalTone} onChange={handleText} />
            <TagInput label="Formatting rules" value={form.formattingRules} onChange={(v) => set('formattingRules', v)} placeholder="e.g. Sentence case for headlines" />
            <TagInput label="Always (brand rules)" value={form.alwaysRules} onChange={(v) => set('alwaysRules', v)} placeholder="e.g. Mention our lifetime warranty when relevant" />
          </div>
        </Advanced>

        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" isLoading={saving} className="w-full sm:w-auto">{state === 'draft' ? 'Approve and save' : 'Save changes'}</Button>
          <button type="button" id="rewrite-voice" disabled={busy} onClick={() => handleGenerate(false)} className="text-sm font-medium text-primary-600 hover:underline disabled:opacity-50">{generating ? 'Writing…' : 'Write it again with AI'}</button>
          <p className="basis-full text-xs text-gray-400 sm:basis-auto">Replaces the Fine-tune section. Your tones and never-say list stay.</p>
        </div>
      </form>
    </>
  );
}
