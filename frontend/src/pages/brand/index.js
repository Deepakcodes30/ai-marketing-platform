import { useState, useEffect } from "react";
import { useRouter } from "next/router";
import { useSelector } from "react-redux";
import {
  useGetBrandProfileQuery,
  useGetBrandProfileOptionsQuery,
  useUpdateBrandProfileMutation,
  useUploadBrandLogoMutation,
} from "../../store/api/brandProfileApi";
import { useGetOrganizationQuery } from "../../store/api/organizationApi";
import AppLayout from "../../components/layout/AppLayout";
import TextField from "../../components/common/TextField";
import TextArea from "../../components/common/TextArea";
import SelectField from "../../components/common/SelectField";
import TagInput from "../../components/common/TagInput";
import MultiSelectChips from "../../components/common/MultiSelectChips";
import ColorSwatchInput from "../../components/common/ColorSwatchInput";
import LogoUploader from "../../components/common/LogoUploader";
import Button from "../../components/common/Button";
import Notice from "../../components/common/Notice";
import FormError from "../../components/common/FormError";
import Spinner from "../../components/common/Spinner";
import { useAuthGuard } from "../../hooks/useAuthGuard";
import { useWorkspaceGuard } from "../../hooks/useWorkspaceGuard";

const emptyForm = {
  name: "",
  website: "",
  description: "",
  mission: "",
  vision: "",
  values: [],
  toneOfVoice: [],
  toneNotes: "",
  targetCustomer: "",
  positioning: "",
  usp: "",
  products: "",
  pricing: "",
  competitors: "",
  brandColors: [],
  headingFont: "",
  bodyFont: "",
  visualStyle: "",
};

// A profile only counts as "saved" once it has at least the basics — an
// empty row created just from a logo upload shouldn't switch to view mode.
const hasMeaningfulProfile = (profile) =>
  !!profile && !!(profile.name || profile.description);

export default function BrandProfilePage() {
  const router = useRouter();
  const { isLoading: authLoading } = useAuthGuard();
  const { isLoading: workspaceLoading } = useWorkspaceGuard();
  const activeOrganizationId = useSelector(
    (state) => state.workspace.activeOrganizationId
  );

  const { data: options, isLoading: optionsLoading } =
    useGetBrandProfileOptionsQuery();
  const { data: profileData, isLoading: profileLoading } =
    useGetBrandProfileQuery(activeOrganizationId, {
      skip: !activeOrganizationId,
    });
  const { data: orgData } = useGetOrganizationQuery(activeOrganizationId, {
    skip: !activeOrganizationId,
  });

  const [form, setForm] = useState(emptyForm);
  const [isEditing, setIsEditing] = useState(false);

  const [
    updateBrandProfile,
    { isLoading: saving, isSuccess: saved, error: saveError },
  ] = useUpdateBrandProfileMutation();
  const [uploadLogo, { isLoading: uploadingLogo, error: logoError }] =
    useUploadBrandLogoMutation();

  const populateForm = (profile) => {
    setForm({
      name: profile.name || "",
      website: profile.website || "",
      description: profile.description || "",
      mission: profile.mission || "",
      vision: profile.vision || "",
      values: profile.values || [],
      toneOfVoice: profile.toneOfVoice || [],
      toneNotes: profile.toneNotes || "",
      targetCustomer: profile.targetCustomer || "",
      positioning: profile.positioning || "",
      usp: profile.usp || "",
      products: profile.products || "",
      pricing: profile.pricing || "",
      competitors: profile.competitors || "",
      brandColors: profile.brandColors || [],
      headingFont: profile.headingFont || "",
      bodyFont: profile.bodyFont || "",
      visualStyle: profile.visualStyle || "",
    });
  };

  useEffect(() => {
    const profile = profileData?.brandProfile;
    if (profile) populateForm(profile);
    if (profileData !== undefined) {
      // Runs whenever fresh data arrives from the server (initial load, or
      // right after a save/upload triggers a refetch) — a profile with the
      // basics filled in shows as read-only; anything less stays editable.
      setIsEditing(!hasMeaningfulProfile(profile));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profileData]);

  if (
    authLoading ||
    workspaceLoading ||
    optionsLoading ||
    profileLoading ||
    !options
  ) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50">
        <Spinner />
      </div>
    );
  }

  const handleChange = (e) =>
    setForm({ ...form, [e.target.name]: e.target.value });
  const setField = (field, val) => setForm({ ...form, [field]: val });

  const handleEdit = () => setIsEditing(true);

  const handleCancel = () => {
    const profile = profileData?.brandProfile;
    if (profile) populateForm(profile);
    setIsEditing(false);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    try {
      await updateBrandProfile({
        organizationId: activeOrganizationId,
        ...form,
      }).unwrap();
      setIsEditing(false);
      setTimeout(() => router.push("/dashboard"), 1200);
    } catch {
      // stays in edit mode; saveError below shows what went wrong
    }
  };

  const handleLogoUpload = async (file) => {
    const formData = new FormData();
    formData.append("logo", file);
    await uploadLogo({ organizationId: activeOrganizationId, formData });
  };

  const canCancel =
    isEditing && hasMeaningfulProfile(profileData?.brandProfile);
  const fieldsDisabled = !isEditing;

  return (
    <AppLayout workspaceName={orgData?.organization?.name}>
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold text-ink-900">
            Brand profile
          </h1>
          <p className="mt-1 text-sm text-gray-500">
            This is what every AI feature will use to understand your brand.
            Fill in what you can now — you can always come back and add more
            later.
          </p>
        </div>
        {!isEditing && (
          <button
            type="button"
            onClick={handleEdit}
            className="shrink-0 rounded-lg border border-gray-300 px-4 py-2.5 text-sm font-semibold text-gray-700 transition hover:border-primary-300">
            Edit
          </button>
        )}
      </div>
      <form onSubmit={handleSubmit} className="mt-8 flex flex-col gap-8">
        {saved && <Notice message="Brand profile saved." />}
        <FormError message={saveError?.data?.message} />

        <section className="rounded-2xl border border-gray-200 bg-white p-6">
          <h2 className="mb-4 font-display text-lg font-semibold text-ink-900">
            Identity
          </h2>
          <div className="flex flex-col gap-4">
            <LogoUploader
              currentLogoUrl={profileData?.brandProfile?.logoUrl}
              onUpload={handleLogoUpload}
              isUploading={uploadingLogo}
              disabled={fieldsDisabled}
            />
            <FormError message={logoError?.data?.message} />
            <TextField
              id="name"
              label="Brand name"
              value={form.name}
              onChange={handleChange}
              disabled={fieldsDisabled}
            />
            <TextField
              id="website"
              label="Website"
              placeholder="example.com"
              value={form.website}
              onChange={handleChange}
              disabled={fieldsDisabled}
            />
          </div>
        </section>

        <section className="rounded-2xl border border-gray-200 bg-white p-6">
          <h2 className="mb-4 font-display text-lg font-semibold text-ink-900">
            Foundations
          </h2>
          <div className="flex flex-col gap-4">
            <TextArea
              id="description"
              label="Brand description"
              rows={3}
              value={form.description}
              onChange={handleChange}
              disabled={fieldsDisabled}
            />
            <TextArea
              id="mission"
              label="Mission"
              rows={2}
              value={form.mission}
              onChange={handleChange}
              disabled={fieldsDisabled}
            />
            <TextArea
              id="vision"
              label="Vision"
              rows={2}
              value={form.vision}
              onChange={handleChange}
              disabled={fieldsDisabled}
            />
            <TagInput
              label="Values"
              value={form.values}
              onChange={(v) => setField("values", v)}
              placeholder="Type a value and press Enter"
              disabled={fieldsDisabled}
            />
            <TextArea
              id="targetCustomer"
              label="Target customer"
              rows={2}
              value={form.targetCustomer}
              onChange={handleChange}
              disabled={fieldsDisabled}
            />
            <TextArea
              id="positioning"
              label="Positioning"
              rows={2}
              value={form.positioning}
              onChange={handleChange}
              disabled={fieldsDisabled}
            />
            <TextArea
              id="usp"
              label="Unique selling proposition"
              rows={2}
              value={form.usp}
              onChange={handleChange}
              disabled={fieldsDisabled}
            />
          </div>
        </section>

        <section className="rounded-2xl border border-gray-200 bg-white p-6">
          <h2 className="mb-4 font-display text-lg font-semibold text-ink-900">
            Voice &amp; style
          </h2>
          <div className="flex flex-col gap-4">
            <MultiSelectChips
              label="Tone of voice"
              options={options.toneOfVoice}
              value={form.toneOfVoice}
              onChange={(v) => setField("toneOfVoice", v)}
              disabled={fieldsDisabled}
            />
            <TextArea
              id="toneNotes"
              label="Tone notes"
              rows={2}
              value={form.toneNotes}
              onChange={handleChange}
              disabled={fieldsDisabled}
            />
            <SelectField
              id="visualStyle"
              label="Visual style"
              options={options.visualStyles}
              value={form.visualStyle}
              onChange={handleChange}
              disabled={fieldsDisabled}
            />
            <ColorSwatchInput
              label="Brand colours"
              value={form.brandColors}
              onChange={(v) => setField("brandColors", v)}
              disabled={fieldsDisabled}
            />
            <div className="grid grid-cols-2 gap-4">
              <TextField
                id="headingFont"
                label="Heading font"
                placeholder="e.g. Sora"
                value={form.headingFont}
                onChange={handleChange}
                disabled={fieldsDisabled}
              />
              <TextField
                id="bodyFont"
                label="Body font"
                placeholder="e.g. Inter"
                value={form.bodyFont}
                onChange={handleChange}
                disabled={fieldsDisabled}
              />
            </div>
          </div>
        </section>

        <section className="rounded-2xl border border-gray-200 bg-white p-6">
          <h2 className="mb-1 font-display text-lg font-semibold text-ink-900">
            Market context
          </h2>
          <p className="mb-4 text-xs text-gray-400">
            Quick notes for now — full product and competitor tracking arrive in
            later steps.
          </p>
          <div className="flex flex-col gap-4">
            <TextArea
              id="products"
              label="Products / services"
              rows={2}
              value={form.products}
              onChange={handleChange}
              disabled={fieldsDisabled}
            />
            <TextArea
              id="pricing"
              label="Pricing overview"
              rows={2}
              value={form.pricing}
              onChange={handleChange}
              disabled={fieldsDisabled}
            />
            <TextArea
              id="competitors"
              label="Known competitors"
              rows={2}
              value={form.competitors}
              onChange={handleChange}
              disabled={fieldsDisabled}
            />
          </div>
        </section>

        {isEditing && (
          <div className="flex items-center gap-4">
            <Button type="submit" isLoading={saving} className="w-fit">
              Save changes
            </Button>
            {canCancel && (
              <button
                type="button"
                onClick={handleCancel}
                className="text-sm font-medium text-gray-500 hover:text-gray-700">
                Cancel
              </button>
            )}
          </div>
        )}
      </form>
    </AppLayout>
  );
}
