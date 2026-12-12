import { useState } from 'react';
import FormError from '../common/FormError';
import { useLazyGetCatalogsQuery, useUpdateDraftCatalogMutation } from '../../store/api/campaignBuilderApi';
import { useLazyGetMerchantCentersQuery, useUpdateGoogleRetailMutation } from '../../store/api/googleCampaignBuilderApi';
import { SOURCE_LABELS } from '../../utils/metaBidding';
import { catalogLine, retailLine, canUseCatalog, checkFeedLabel } from '../../utils/catalogSales';

const field = 'rounded-lg border border-gray-200 px-3 py-2 text-sm';
const serverMessage = (error) => error?.data?.error?.message || error?.data?.message || null;

function Why({ reason, attr }) {
  if (!reason) return null;
  return (
    <>
      {Array.isArray(reason.lines) && reason.lines.map((line, i) => <p key={i} {...{ [`data-${attr}-reason`]: true }} className="mt-0.5">{line}</p>)}
      {reason.aiWhy && <p {...{ [`data-${attr}-ai`]: true }} className="mt-0.5 text-gray-500">The AI said: {reason.aiWhy}</p>}
    </>
  );
}

// Meta: which catalog and product set a sales campaign promotes. The platform proposes (the AI picks between the product sets Meta lists) and says why; the person can change it
// or turn catalog ads off while the draft can still change.
export function CatalogPanel({ draft, organizationId, canChange }) {
  const [loadCatalogs, catalogsResult] = useLazyGetCatalogsQuery();
  const [save, { isLoading, error }] = useUpdateDraftCatalogMutation();
  const [editing, setEditing] = useState(false);
  const [catalogId, setCatalogId] = useState('');
  const [setId, setSetId] = useState('');
  const editable = draft.status === 'draft' && canChange;
  if (!canUseCatalog(draft) && !draft.catalogId) return null;
  const catalogs = catalogsResult.data || [];
  const catalog = catalogs.find((c) => c.id === catalogId);

  const start = async () => {
    setCatalogId(draft.catalogId || ''); setSetId(draft.productSetId || ''); setEditing(true);
    loadCatalogs({ organizationId, adAccountId: draft.adAccountId || draft.adAccount?.id }, false);
  };
  const pickCatalog = (id) => { setCatalogId(id); const c = catalogs.find((x) => x.id === id); setSetId(c && c.productSets[0] ? c.productSets[0].id : ''); };
  const submit = async () => {
    const body = setId === 'none' ? { useCatalog: false } : { catalogId, productSetId: setId };
    const r = await save({ organizationId, draftId: draft.id, ...body });
    if (!r || !r.error) setEditing(false);
  };
  const loadError = catalogsResult.isError ? serverMessage(catalogsResult.error) || 'Could not read your catalogs.' : null;

  return (
    <div data-catalog className="mt-3 rounded-xl border border-gray-100 bg-gray-50 p-3 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <p className="font-medium text-ink-900">Product catalog</p>
        {draft.catalogReason?.source && <span data-catalog-source className="rounded-full bg-primary-50 px-2 py-0.5 text-[11px] text-primary-700">{SOURCE_LABELS[draft.catalogReason.source]}</span>}
        {editable && !editing && <button type="button" onClick={start} data-catalog-edit className="ml-auto font-medium text-primary-600 hover:underline">Change</button>}
      </div>
      {!editing && (
        <div className="mt-1 text-gray-600">
          <p data-catalog-summary className="font-medium text-ink-900">{catalogLine(draft)}</p>
          <Why reason={draft.catalogReason} attr="catalog" />
        </div>
      )}
      {editing && (
        <div data-catalog-form className="mt-2 flex flex-col gap-3">
          {catalogsResult.isFetching && <p data-catalog-loading className="text-gray-500">Reading your catalogs from Meta…</p>}
          {loadError && <p data-catalog-load-error className="text-danger-500">{loadError}</p>}
          {!catalogsResult.isFetching && !loadError && catalogs.length === 0 && (
            <p data-catalog-none className="text-gray-500">No product catalog with products in it was found for this ad account. For a Shopify store, connect it to Meta with the Facebook &amp; Instagram app, then try again.</p>
          )}
          {catalogs.length > 1 && (
            <label className="flex flex-col gap-1">
              <span className="font-medium text-ink-900">Catalog</span>
              <select value={catalogId} onChange={(e) => pickCatalog(e.target.value)} data-catalog-select className={`max-w-sm ${field}`}>
                {catalogs.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.productCount} products)</option>)}
              </select>
            </label>
          )}
          {catalog && (
            <fieldset>
              <legend className="font-medium text-ink-900">Show products from</legend>
              <div className="mt-1 flex flex-col gap-1.5">
                {catalog.productSets.map((s) => (
                  <label key={s.id} className="flex items-center gap-2">
                    <input type="radio" name={`set-${draft.id}`} checked={setId === s.id} onChange={() => setSetId(s.id)} data-catalog-set={s.id} />
                    <span>{s.name} <span className="text-gray-500">({s.productCount} products)</span></span>
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          <label className="flex items-center gap-2">
            <input type="radio" name={`set-${draft.id}`} checked={setId === 'none'} onChange={() => setSetId('none')} data-catalog-off />
            <span>Don&apos;t use a catalog (ads with your own pictures)</span>
          </label>
          <FormError message={serverMessage(error)} />
          <div className="flex items-center gap-3">
            <button type="button" onClick={submit} disabled={isLoading || !setId || (setId !== 'none' && !catalogId)} data-catalog-save className="rounded-lg bg-primary-600 px-3 py-1.5 font-medium text-white disabled:opacity-50">{isLoading ? 'Saving…' : 'Save'}</button>
            <button type="button" onClick={() => setEditing(false)} data-catalog-cancel className="text-gray-400 hover:text-gray-600">Cancel</button>
          </div>
        </div>
      )}
    </div>
  );
}

// Google: whether a Performance Max campaign advertises the products of a linked Merchant Center.
export function RetailPanel({ draft, organizationId, canChange }) {
  const [loadMerchants, merchantsResult] = useLazyGetMerchantCentersQuery();
  const [save, { isLoading, error }] = useUpdateGoogleRetailMutation();
  const [editing, setEditing] = useState(false);
  const [choice, setChoice] = useState('');
  const [label, setLabel] = useState('');
  if (draft.advertisingChannelType !== 'PERFORMANCE_MAX') return null;
  const editable = draft.status === 'draft' && canChange;
  const merchants = merchantsResult.data || [];
  const problem = editing && choice !== 'none' ? checkFeedLabel(label) : '';
  const loadError = merchantsResult.isError ? serverMessage(merchantsResult.error) || 'Could not read your Merchant Centers.' : null;

  const start = () => {
    setChoice(draft.merchantId || ''); setLabel(draft.feedLabel || ''); setEditing(true);
    loadMerchants({ organizationId, adAccountId: draft.adAccountId || draft.adAccount?.id }, false);
  };
  const submit = async () => {
    const body = choice === 'none' ? { useMerchant: false } : { merchantId: choice, feedLabel: label.trim() };
    const r = await save({ organizationId, draftId: draft.id, ...body });
    if (!r || !r.error) setEditing(false);
  };

  return (
    <div data-retail className="mb-3 rounded-xl border border-gray-100 bg-gray-50 p-3 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <p className="font-medium text-ink-900">Product feed</p>
        {draft.retailReason?.source && <span data-retail-source className="rounded-full bg-primary-50 px-2 py-0.5 text-[11px] text-primary-700">{SOURCE_LABELS[draft.retailReason.source]}</span>}
        {editable && !editing && <button type="button" onClick={start} data-retail-edit className="ml-auto font-medium text-primary-600 hover:underline">Change</button>}
      </div>
      {!editing && (
        <div className="mt-1 text-gray-600">
          <p data-retail-summary className="font-medium text-ink-900">{retailLine(draft)}</p>
          <Why reason={draft.retailReason} attr="retail" />
          {!draft.merchantId && <p data-retail-hint className="mt-0.5">Linking a Merchant Center to this Google Ads account lets Google show your products with their prices.</p>}
        </div>
      )}
      {editing && (
        <div data-retail-form className="mt-2 flex flex-col gap-3">
          {merchantsResult.isFetching && <p data-retail-loading className="text-gray-500">Reading the Merchant Centers linked to your Google Ads account…</p>}
          {loadError && <p data-retail-load-error className="text-danger-500">{loadError}</p>}
          {!merchantsResult.isFetching && !loadError && merchants.length === 0 && (
            <p data-retail-none className="text-gray-500">No Merchant Center is linked to this Google Ads account. Link one in Google Ads (Tools, then Linked accounts), then try again.</p>
          )}
          <fieldset>
            <div className="flex flex-col gap-1.5">
              {merchants.map((m) => (
                <label key={m.id} className="flex items-center gap-2">
                  <input type="radio" name={`merchant-${draft.id}`} checked={choice === m.id} onChange={() => setChoice(m.id)} data-retail-merchant={m.id} />
                  <span>Merchant Center {m.name ? `"${m.name}" ` : ''}<span className="text-gray-500">(account {m.id})</span></span>
                </label>
              ))}
              <label className="flex items-center gap-2">
                <input type="radio" name={`merchant-${draft.id}`} checked={choice === 'none'} onChange={() => setChoice('none')} data-retail-off />
                <span>Don&apos;t use a product feed</span>
              </label>
            </div>
          </fieldset>
          {choice && choice !== 'none' && (
            <label className="flex flex-col gap-1">
              <span className="font-medium text-ink-900">Feed label <span className="font-normal text-gray-500">(optional; leave empty to use every feed of this Merchant Center)</span></span>
              <input type="text" value={label} onChange={(e) => setLabel(e.target.value)} maxLength={40} autoComplete="off" data-retail-label className={`w-48 ${field}`} />
            </label>
          )}
          {problem && <p data-retail-problem className="text-danger-500">{problem}</p>}
          <FormError message={serverMessage(error)} />
          <div className="flex items-center gap-3">
            <button type="button" onClick={submit} disabled={isLoading || !choice || !!problem} data-retail-save className="rounded-lg bg-primary-600 px-3 py-1.5 font-medium text-white disabled:opacity-50">{isLoading ? 'Saving…' : 'Save'}</button>
            <button type="button" onClick={() => setEditing(false)} data-retail-cancel className="text-gray-400 hover:text-gray-600">Cancel</button>
          </div>
        </div>
      )}
    </div>
  );
}
