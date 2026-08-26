import { useState } from 'react';
import { useRouter } from 'next/router';
import { useDispatch } from 'react-redux';
import {
  useCreateOrganizationMutation,
  useGetOrganizationOptionsQuery,
} from '../../store/api/organizationApi';
import { useSetActiveOrganizationMutation } from '../../store/api/userApi';
import { setActiveOrganization } from '../../store/slices/workspaceSlice';
import { useAuthGuard } from '../../hooks/useAuthGuard';
import AuthLayout from '../../components/layout/AuthLayout';
import TextField from '../../components/common/TextField';
import TextArea from '../../components/common/TextArea';
import SelectField from '../../components/common/SelectField';
import Button from '../../components/common/Button';
import FormError from '../../components/common/FormError';
import Spinner from '../../components/common/Spinner';

const initialForm = {
  name: '',
  website: '',
  industry: '',
  country: '',
  currency: '',
  businessType: '',
  description: '',
  targetMarket: '',
  businessStage: '',
};

export default function NewWorkspacePage() {
  const router = useRouter();
  const dispatch = useDispatch();
  const { isLoading: authLoading, status } = useAuthGuard();
  const { data: options, isLoading: optionsLoading } = useGetOrganizationOptionsQuery(undefined, {
    skip: status !== 'authenticated',
  });
  const [form, setForm] = useState(initialForm);
  const [createOrganization, { isLoading, error }] = useCreateOrganizationMutation();
  const [persistActiveOrganization] = useSetActiveOrganizationMutation();

  if (authLoading || optionsLoading || !options) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50">
        <Spinner />
      </div>
    );
  }

  const handleChange = (e) => setForm({ ...form, [e.target.name]: e.target.value });

  const handleSubmit = async (e) => {
    e.preventDefault();
    try {
      const data = await createOrganization(form).unwrap();
      dispatch(setActiveOrganization(data.organization.id));
      persistActiveOrganization({ organizationId: data.organization.id }).catch(() => {});
      router.push('/dashboard');
    } catch {
      // surfaced via `error` below
    }
  };

  return (
    <AuthLayout title="Set up your business" subtitle="Tell us about the business you're marketing">
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <FormError message={error?.data?.message} />
        <TextField id="name" label="Business name" value={form.name} onChange={handleChange} required />
        <TextField
          id="website"
          label="Website"
          placeholder="example.com"
          value={form.website}
          onChange={handleChange}
        />
        <div className="grid grid-cols-2 gap-4">
          <SelectField
            id="industry"
            label="Industry"
            options={options.industries}
            value={form.industry}
            onChange={handleChange}
            required
          />
          <SelectField
            id="businessType"
            label="Business type"
            options={options.businessTypes}
            value={form.businessType}
            onChange={handleChange}
            required
          />
        </div>
        <div className="grid grid-cols-2 gap-4">
          <SelectField
            id="country"
            label="Country"
            options={options.countries}
            value={form.country}
            onChange={handleChange}
            required
          />
          <SelectField
            id="currency"
            label="Currency"
            options={options.currencies}
            value={form.currency}
            onChange={handleChange}
            required
          />
        </div>
        <SelectField
          id="businessStage"
          label="Business stage"
          options={options.businessStages}
          value={form.businessStage}
          onChange={handleChange}
          required
        />
        <TextArea
          id="description"
          label="Business description"
          rows={3}
          value={form.description}
          onChange={handleChange}
          required
        />
        <TextArea
          id="targetMarket"
          label="Target market"
          rows={2}
          value={form.targetMarket}
          onChange={handleChange}
        />
        <Button type="submit" isLoading={isLoading} className="mt-2 w-full">
          Create workspace
        </Button>
      </form>
    </AuthLayout>
  );
}
