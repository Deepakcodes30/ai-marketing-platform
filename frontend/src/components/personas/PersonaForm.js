import { useState, useEffect } from 'react';
import TextField from '../common/TextField';
import TagInput from '../common/TagInput';
import Button from '../common/Button';
import FormError from '../common/FormError';

const emptyForm = {
  name: '',
  demographics: { ageRange: '', gender: '', location: '', occupation: '', incomeLevel: '' },
  goals: [],
  painPoints: [],
  desires: [],
  objections: [],
  buyingTriggers: [],
  buyingBarriers: [],
  preferredChannels: [],
  contentPreferences: [],
};

export default function PersonaForm({ initialValues, onSubmit, isSaving, error, submitLabel = 'Save persona' }) {
  const [form, setForm] = useState(emptyForm);

  useEffect(() => {
    if (initialValues) {
      setForm({
        name: initialValues.name || '',
        demographics: {
          ageRange: initialValues.demographics?.ageRange || '',
          gender: initialValues.demographics?.gender || '',
          location: initialValues.demographics?.location || '',
          occupation: initialValues.demographics?.occupation || '',
          incomeLevel: initialValues.demographics?.incomeLevel || '',
        },
        goals: initialValues.goals || [],
        painPoints: initialValues.painPoints || [],
        desires: initialValues.desires || [],
        objections: initialValues.objections || [],
        buyingTriggers: initialValues.buyingTriggers || [],
        buyingBarriers: initialValues.buyingBarriers || [],
        preferredChannels: initialValues.preferredChannels || [],
        contentPreferences: initialValues.contentPreferences || [],
      });
    }
  }, [initialValues]);

  const handleNameChange = (e) => setForm({ ...form, name: e.target.value });
  const handleDemoChange = (field, value) =>
    setForm({ ...form, demographics: { ...form.demographics, [field]: value } });
  const setField = (field, val) => setForm({ ...form, [field]: val });

  const handleSubmit = (e) => {
    e.preventDefault();
    onSubmit(form);
  };

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-6">
      <FormError message={error?.data?.message} />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="rounded-2xl border border-gray-200 bg-white p-6">
          <h2 className="mb-4 font-display text-lg font-semibold text-ink-900">Identity</h2>
          <div className="flex flex-col gap-4">
            <TextField id="name" label="Persona name" value={form.name} onChange={handleNameChange} required />
            <div className="grid grid-cols-2 gap-4">
              <TextField
                id="ageRange"
                label="Age range"
                placeholder="e.g. 25-34"
                value={form.demographics.ageRange}
                onChange={(e) => handleDemoChange('ageRange', e.target.value)}
              />
              <TextField
                id="gender"
                label="Gender"
                value={form.demographics.gender}
                onChange={(e) => handleDemoChange('gender', e.target.value)}
              />
              <TextField
                id="location"
                label="Location"
                value={form.demographics.location}
                onChange={(e) => handleDemoChange('location', e.target.value)}
              />
              <TextField
                id="occupation"
                label="Occupation"
                value={form.demographics.occupation}
                onChange={(e) => handleDemoChange('occupation', e.target.value)}
              />
            </div>
            <TextField
              id="incomeLevel"
              label="Income level"
              value={form.demographics.incomeLevel}
              onChange={(e) => handleDemoChange('incomeLevel', e.target.value)}
            />
          </div>
        </section>

        <section className="rounded-2xl border border-gray-200 bg-white p-6">
          <h2 className="mb-4 font-display text-lg font-semibold text-ink-900">Motivation</h2>
          <div className="flex flex-col gap-4">
            <TagInput label="Goals" value={form.goals} onChange={(v) => setField('goals', v)} placeholder="Add a goal" />
            <TagInput label="Pain points" value={form.painPoints} onChange={(v) => setField('painPoints', v)} placeholder="Add a pain point" />
            <TagInput label="Desires" value={form.desires} onChange={(v) => setField('desires', v)} placeholder="Add a desire" />
          </div>
        </section>

        <section className="rounded-2xl border border-gray-200 bg-white p-6">
          <h2 className="mb-4 font-display text-lg font-semibold text-ink-900">Buying behaviour</h2>
          <div className="flex flex-col gap-4">
            <TagInput label="Objections" value={form.objections} onChange={(v) => setField('objections', v)} placeholder="Add an objection" />
            <TagInput label="Buying triggers" value={form.buyingTriggers} onChange={(v) => setField('buyingTriggers', v)} placeholder="Add a trigger" />
            <TagInput label="Buying barriers" value={form.buyingBarriers} onChange={(v) => setField('buyingBarriers', v)} placeholder="Add a barrier" />
          </div>
        </section>

        <section className="rounded-2xl border border-gray-200 bg-white p-6">
          <h2 className="mb-4 font-display text-lg font-semibold text-ink-900">Reaching them</h2>
          <div className="flex flex-col gap-4">
            <TagInput
              label="Preferred channels"
              value={form.preferredChannels}
              onChange={(v) => setField('preferredChannels', v)}
              placeholder="e.g. Instagram"
            />
            <TagInput
              label="Content preferences"
              value={form.contentPreferences}
              onChange={(v) => setField('contentPreferences', v)}
              placeholder="e.g. Short video demos"
            />
          </div>
        </section>
      </div>

      <Button type="submit" isLoading={isSaving} className="w-fit">
        {submitLabel}
      </Button>
    </form>
  );
}
