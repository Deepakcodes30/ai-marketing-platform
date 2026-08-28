import { useState, useEffect } from 'react';
import TextField from '../common/TextField';
import TextArea from '../common/TextArea';
import TagInput from '../common/TagInput';
import Button from '../common/Button';
import FormError from '../common/FormError';

const emptyForm = { name: '', description: '', objective: '', exampleTopics: [] };

export default function ContentPillarForm({ initialValues, onSubmit, isSaving, error, submitLabel = 'Save pillar' }) {
  const [form, setForm] = useState(emptyForm);

  useEffect(() => {
    if (initialValues) {
      setForm({
        name: initialValues.name || '',
        description: initialValues.description || '',
        objective: initialValues.objective || '',
        exampleTopics: initialValues.exampleTopics || [],
      });
    }
  }, [initialValues]);

  const handleChange = (e) => setForm({ ...form, [e.target.name]: e.target.value });

  const handleSubmit = (e) => {
    e.preventDefault();
    onSubmit(form);
  };

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4 rounded-2xl border border-gray-200 bg-white p-6">
      <FormError message={error?.data?.message} />
      <TextField id="name" label="Pillar name" placeholder="e.g. Education" value={form.name} onChange={handleChange} required />
      <TextArea id="description" label="Description" rows={2} value={form.description} onChange={handleChange} />
      <TextField id="objective" label="Objective" placeholder="e.g. Build trust and authority" value={form.objective} onChange={handleChange} />
      <TagInput
        label="Example topics"
        value={form.exampleTopics}
        onChange={(v) => setForm({ ...form, exampleTopics: v })}
        placeholder="Add an example topic"
      />
      <Button type="submit" isLoading={isSaving} className="w-fit">
        {submitLabel}
      </Button>
    </form>
  );
}
