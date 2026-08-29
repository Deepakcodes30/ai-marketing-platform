import { useState, useEffect } from 'react';
import { useSelector } from 'react-redux';
import { useGetBrandVoiceQuery, useUpsertBrandVoiceMutation, useGenerateBrandVoiceMutation } from '../../store/api/brandVoiceApi';
import AppLayout from '../../components/layout/AppLayout';
import TagInput from '../../components/common/TagInput';
import TextArea from '../../components/common/TextArea';
import Button from '../../components/common/Button';
import FormError from '../../components/common/FormError';
import Notice from '../../components/common/Notice';
import Spinner from '../../components/common/Spinner';
import { useAuthGuard } from '../../hooks/useAuthGuard';
import { useWorkspaceGuard } from '../../hooks/useWorkspaceGuard';

const emptyForm = {
  wordsToUse: [],
  wordsToAvoid: [],
  sentenceStyle: '',
  emotionalTone: '',
  formattingRules: [],
  alwaysRules: [],
  neverRules: [],
};

export default function BrandVoicePage() {
  const { isLoading: authLoading } = useAuthGuard();
  const { isLoading: workspaceLoading } = useWorkspaceGuard();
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

  if (authLoading || workspaceLoading || voiceLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50">
        <Spinner />
      </div>
    );
  }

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
    <AppLayout>
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold text-ink-900">Brand voice</h1>
          <p className="mt-1 text-base text-gray-500">
            Your permanent voice profile — every future AI writing feature will follow this.
          </p>
        </div>
        <Button type="button" onClick={handleGenerate} isLoading={generating}>
          {profile ? 'Regenerate with AI' : 'Generate with AI'}
        </Button>
      </div>
      <FormError message={generateError?.data?.message} />

      <form onSubmit={handleSave} className="mt-8 flex flex-col gap-6 rounded-2xl bg-white p-6 shadow-sm">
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
    </AppLayout>
  );
}
