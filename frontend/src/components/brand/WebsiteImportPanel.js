import { useState } from 'react';
import { useCreateWebsiteImportMutation, useApplyWebsiteImportMutation } from '../../store/api/websiteImportApi';
import TextField from '../common/TextField';
import Button from '../common/Button';
import FormError from '../common/FormError';
import Notice from '../common/Notice';
import CreditCost from '../common/CreditCost';

const FIELD_LABELS = {
  aboutSummary: 'About / description',
  mission: 'Mission',
  vision: 'Vision',
  usps: 'Unique selling points',
  pricingSummary: 'Pricing overview',
  products: 'Products & services',
  brandMessaging: 'Positioning / messaging',
  detectedColors: 'Brand colours (detected)',
  detectedFonts: 'Fonts (detected)',
};

const formatValue = (field, data) => {
  if (field === 'products') {
    const combined = [...(data.products || []), ...(data.services || [])];
    return combined.length ? combined.join(', ') : '—';
  }
  const value = data[field];
  if (Array.isArray(value)) return value.length ? value.join(', ') : '—';
  return value || '—';
};

export default function WebsiteImportPanel({ organizationId, defaultUrl }) {
  const [url, setUrl] = useState(defaultUrl || '');
  const [selectedFields, setSelectedFields] = useState([]);

  const [createImport, { data: importData, isLoading: importing, error: importError }] =
    useCreateWebsiteImportMutation();
  const [applyImport, { isLoading: applying, isSuccess: applied, error: applyError }] =
    useApplyWebsiteImportMutation();

  const result = importData?.websiteImport;
  const extracted = result?.extractedData;

  const handleImport = async (e) => {
    e.preventDefault();
    setSelectedFields([]);
    await createImport({ organizationId, websiteUrl: url });
  };

  const toggleField = (field) => {
    setSelectedFields((prev) => (prev.includes(field) ? prev.filter((f) => f !== field) : [...prev, field]));
  };

  const handleApply = async () => {
    if (selectedFields.length === 0 || !result) return;
    await applyImport({ organizationId, importId: result.id, fields: selectedFields });
  };

  const hasExtras =
    extracted &&
    (extracted.faqs?.length > 0 ||
      extracted.customerPromises?.length > 0 ||
      extracted.contactInfo?.email ||
      extracted.existingMarketingCopy?.length > 0);

  return (
    <section className="rounded-2xl bg-white p-6 shadow-sm">
      <h2 className="mb-1 font-display text-lg font-semibold text-ink-900">Import from your website</h2>
      <p className="mb-4 text-xs text-gray-400">
        Point this at your website and Claude will read it and pull out the basics — you choose what to
        keep. Only what you apply to your brand profile is used by the AI; the rest is kept on file but not
        treated as fact.
      </p>

      <form onSubmit={handleImport} className="flex items-end gap-3">
        <div className="flex-1">
          <TextField
            id="importUrl"
            label="Website URL"
            placeholder="example.com"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            disabled={importing}
            required
          />
        </div>
        <Button type="submit" isLoading={importing} className="mb-0.5">
          Import
        </Button>
        <CreditCost action="website_import" className="mb-3" />
      </form>
      <FormError message={importError?.data?.message} />
      {importing && (
        <p className="mt-3 text-xs text-gray-400">
          Fetching your homepage and a few common pages (about, pricing, contact, FAQ), then asking Claude
          to summarize it. This can take up to 15–20 seconds.
        </p>
      )}

      {extracted && (
        <div className="mt-6 border-t border-gray-100 pt-5">
          <p className="mb-3 text-sm font-medium text-ink-900">
            Here&apos;s what we found — check anything you&apos;d like applied to your brand profile so the AI can use it:
          </p>
          <div className="flex flex-col gap-3">
            {Object.keys(FIELD_LABELS).map((field) => (
              <label key={field} className="flex items-start gap-3 rounded-lg bg-gray-50 p-3">
                <input
                  type="checkbox"
                  className="mt-0.5"
                  checked={selectedFields.includes(field)}
                  onChange={() => toggleField(field)}
                />
                <span className="flex-1 text-sm">
                  <span className="font-medium text-ink-900">{FIELD_LABELS[field]}: </span>
                  {field === 'detectedColors' ? (
                    <span className="mt-1 inline-flex flex-wrap items-center gap-1.5 align-middle">
                      {(extracted.detectedColors || []).length === 0 ? (
                        <span className="text-gray-600">—</span>
                      ) : (
                        extracted.detectedColors.map((hex) => (
                          <span
                            key={hex}
                            className="inline-flex items-center gap-1 rounded-full border border-gray-200 px-1.5 py-0.5 text-xs text-gray-600"
                          >
                            <span
                              className="h-3 w-3 rounded-full border border-gray-300"
                              style={{ backgroundColor: hex }}
                            />
                            {hex}
                          </span>
                        ))
                      )}
                    </span>
                  ) : (
                    <span className="text-gray-600">{formatValue(field, extracted)}</span>
                  )}
                </span>
              </label>
            ))}
          </div>

          {hasExtras && (
            <div className="mt-4 rounded-lg bg-gray-50 p-3 text-xs text-gray-500">
              Also found (saved for later use — doesn&apos;t map to a brand profile field yet):
              {extracted.faqs?.length > 0 && (
                <span className="mt-1 block">
                  • {extracted.faqs.length} FAQ{extracted.faqs.length > 1 ? 's' : ''}
                </span>
              )}
              {extracted.customerPromises?.length > 0 && (
                <span className="mt-1 block">• {extracted.customerPromises.length} customer promise(s)</span>
              )}
              {extracted.contactInfo?.email && (
                <span className="mt-1 block">• Contact: {extracted.contactInfo.email}</span>
              )}
              {extracted.existingMarketingCopy?.length > 0 && (
                <span className="mt-1 block">
                  • {extracted.existingMarketingCopy.length} existing marketing line(s)
                </span>
              )}
            </div>
          )}

          {applied && (
            <div className="mt-4">
              <Notice message="Applied to your brand profile. The AI will use it from now on." />
            </div>
          )}
          <FormError message={applyError?.data?.message} />

          <Button
            type="button"
            onClick={handleApply}
            isLoading={applying}
            disabled={selectedFields.length === 0}
            className="mt-4 w-fit"
          >
            Apply selected ({selectedFields.length})
          </Button>
        </div>
      )}
    </section>
  );
}
