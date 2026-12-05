// The Brand voice view of Settings > Brand & Business (it used to be its own page under Content). How the brand sounds is set once, so it lives with the rest of the brand.
import { useState, useEffect } from 'react';
import { useSelector } from 'react-redux';
import { useGetBrandVoiceQuery, useUpsertBrandVoiceMutation, useGenerateBrandVoiceMutation } from '../../../store/api/brandVoiceApi';
import PanelHeader from '../../common/PanelHeader';
import TagInput from '../../common/TagInput';
import TextArea from '../../common/TextArea';
import Button from '../../common/Button';
import FormError from '../../common/FormError';
import Notice from '../../common/Notice';
import Spinner from '../../common/Spinner';

const emptyForm = {
  wordsToUse: [],
  wordsToAvoid: [],
  sentenceStyle: '',
  emotionalTone: '',
  formattingRules: [],
  alwaysRules: [],
  neverRules: [],
};

export default function BrandVoicePanel() {
  const activeOrganizationId = useSelector((state) => state.workspace.activeOrganizationId);

  const [form, setForm] = useState(emptyForm);

  const { data, isLoading: voiceLoading } = useGetBrandVoiceQuery(activeOrganizationId, {
    skip: !activeOrganizationId,
  });
  const [upsertVoice, { isLoading: saving, isSuccess: saved, error: saveError }] = useUpsertBrandVoiceMutation();
  const [generateVoice, { isLoading: generating, error: generateError }] = useGenerateBrandVoiceMutation();

  const profile = data?.profile;

  useEffect(() => {
    if (profile) {
      setForm({
        wordsToUse: profile.wordsToUse || [],
        wordsToAvoid: profile.wordsToAvoid || [],
        sentenceStyle: profile.sentenceStyle || '',
        emotionalTone: profile.emotionalTone || '',
        formattingRules: profile.formattingRules || [],
        alwaysRules: profile.alwaysRules || [],
        neverRules: profile.neverRules || [],
      });
    }
  }, [profile]);

  if (voiceLoading) return <div className="flex justify-center py-12"><Spinner /></div>;

  const handleChange = (e) => setForm({ ...form, [e.target.name]: e.target.value });
  const setField = (field, val) => setForm({ ...form, [field]: val });

  const handleSave = async (e) => {
    e.preventDefault();
    await upsertVoice({ organizationId: activeOrganizationId, ...form });
  };

  const handleGenerate = async () => {
    if (profile) {
      const confirmed = window.confirm(
        'This will overwrite your current brand voice profile with a freshly generated one. Continue?'
      );
      if (!confirmed) return;
    }
    await generateVoice(activeOrganizationId);
  };

  return (
    <>
      <PanelHeader title="Brand voice" description="How your brand sounds. You set it once; the AI follows it whenever it writes for you." primary={{ label: profile ? 'Regenerate with AI' : 'Generate with AI', onClick: handleGenerate, loading: generating, loadingLabel: 'Generating…' }} />
      <FormError message={generateError?.data?.message} />

      <form onSubmit={handleSave} className="mt-4 flex flex-col gap-6 rounded-2xl bg-white p-6 shadow-sm">
        <FormError message={saveError?.data?.message} />
        {saved && <Notice message="Brand voice saved." />}

        <TagInput
          label="Words to use"
          value={form.wordsToUse}
          onChange={(v) => setField('wordsToUse', v)}
          placeholder="Add a word or phrase"
        />
        <TagInput
          label="Words to avoid"
          value={form.wordsToAvoid}
          onChange={(v) => setField('wordsToAvoid', v)}
          placeholder="Add a word or phrase"
        />
        <TextArea
          id="sentenceStyle"
          label="Sentence style"
          rows={2}
          placeholder="e.g. Short, punchy sentences. Second person."
          value={form.sentenceStyle}
          onChange={handleChange}
        />
        <TextArea
          id="emotionalTone"
          label="Emotional tone"
          rows={2}
          placeholder="e.g. Warm, confident, occasionally playful."
          value={form.emotionalTone}
          onChange={handleChange}
        />
        <TagInput
          label="Formatting rules"
          value={form.formattingRules}
          onChange={(v) => setField('formattingRules', v)}
          placeholder="e.g. Sentence case for headlines"
        />
        <TagInput
          label="Always (brand rules)"
          value={form.alwaysRules}
          onChange={(v) => setField('alwaysRules', v)}
          placeholder="e.g. Mention our lifetime warranty when relevant"
        />
        <TagInput
          label="Never say"
          value={form.neverRules}
          onChange={(v) => setField('neverRules', v)}
          placeholder="e.g. Never promise unapproved discounts"
        />

        <Button type="submit" isLoading={saving} className="w-fit">
          Save changes
        </Button>
      </form>
    </>
  );
}
