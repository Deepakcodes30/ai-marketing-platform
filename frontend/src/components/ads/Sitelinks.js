import { useState } from 'react';
import FormError from '../common/FormError';
import { useUpdateGoogleSitelinksMutation, useGetGoogleSitelinkSuggestionsQuery } from '../../store/api/googleCampaignBuilderApi';
import { LIMITS, checkSitelink, listProblem, toPayload, summaryLine, kindLabel, outcomeNote, blankRow } from '../../utils/sitelinks';
import { shownLink, isOtherSite, safeHref } from '../../utils/destinationLink';

let seq = 0;
const keyed = (row) => ({ ...row, _k: (seq += 1) });
const input = 'w-full rounded-lg border border-gray-200 px-3 py-1.5 text-sm';

const adPages = (draft) => (draft.adGroups || []).flatMap((g) => (g.ads || []).map((a) => a.finalUrl)).filter(Boolean);

function Counter({ value, max }) {
  const n = String(value || '').trim().length;
  return <span className={`text-[11px] ${n > max ? 'text-danger-500' : 'text-gray-400'}`}>{n}/{max}</span>;
}

function Row({ row, index, onChange, onRemove }) {
  const problem = checkSitelink(row);
  const set = (k) => (e) => onChange(index, { ...row, [k]: e.target.value, edited: true });
  return (
    <li data-sitelink-row className="rounded-lg bg-white p-3">
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="text-xs text-gray-500">Link text <Counter value={row.linkText} max={LIMITS.TEXT} />
          <input data-sitelink-text aria-label={`Sitelink ${index + 1} link text`} className={`mt-0.5 ${input}`} value={row.linkText} onChange={set('linkText')} />
        </label>
        <label className="text-xs text-gray-500">Page it goes to
          <input data-sitelink-url aria-label={`Sitelink ${index + 1} page`} inputMode="url" autoComplete="off" className={`mt-0.5 ${input}`} value={row.finalUrl} onChange={set('finalUrl')} placeholder="https://yourshop.com/pages/about-us" />
        </label>
        <label className="text-xs text-gray-500">Description, line 1 (optional) <Counter value={row.description1} max={LIMITS.DESCRIPTION} />
          <input data-sitelink-desc1 aria-label={`Sitelink ${index + 1} description line 1`} className={`mt-0.5 ${input}`} value={row.description1 || ''} onChange={set('description1')} />
        </label>
        <label className="text-xs text-gray-500">Description, line 2 <Counter value={row.description2} max={LIMITS.DESCRIPTION} />
          <input data-sitelink-desc2 aria-label={`Sitelink ${index + 1} description line 2`} className={`mt-0.5 ${input}`} value={row.description2 || ''} onChange={set('description2')} />
        </label>
      </div>
      <div className="mt-1 flex items-start justify-between gap-2">
        <p data-sitelink-problem={problem ? '' : undefined} className="text-xs text-danger-500">{problem}</p>
        <button type="button" data-sitelink-remove onClick={() => onRemove(index)} className="shrink-0 text-xs font-medium text-gray-400 hover:text-danger-500">Remove</button>
      </div>
    </li>
  );
}

// The extra links under a Google Search ad. Proposed from the business's own pages and products when the draft is made; while the draft is waiting a person can change the
// words and pages, take some off and add others. Created on Google only when the campaign is approved.
export default function SitelinksPanel({ draft, organizationId, canChange }) {
  const [editing, setEditing] = useState(false);
  const [rows, setRows] = useState([]);
  const [save, { isLoading: saving, error: saveError }] = useUpdateGoogleSitelinksMutation();
  const { data: suggestions = [] } = useGetGoogleSitelinkSuggestionsQuery({ organizationId, draftId: draft.id }, { skip: !editing });
  if (draft.advertisingChannelType !== 'SEARCH') return null;
  const list = draft.assets?.sitelinks || [];
  const editable = draft.status === 'draft' && canChange;
  const outcome = draft.status !== 'draft' ? outcomeNote(draft.assets?.sitelinkOutcome) : null;
  const adUrls = adPages(draft);
  const site = adUrls[0] || null;

  const start = () => { setRows(list.map((x) => keyed({ ...x, description1: x.description1 || '', description2: x.description2 || '' }))); setEditing(true); };
  const change = (i, row) => setRows((cur) => cur.map((r, j) => (j === i ? row : r)));
  const remove = (i) => setRows((cur) => cur.filter((_, j) => j !== i));
  const addSuggestion = (e) => {
    const s = suggestions.find((x) => x.finalUrl === e.target.value);
    if (s) setRows((cur) => [...cur, keyed({ linkText: s.linkText, description1: s.description1 || '', description2: s.description2 || '', finalUrl: s.finalUrl, kind: s.kind })]);
  };
  const problems = rows.map(checkSitelink);
  const whole = listProblem(rows);
  const blocked = problems.some(Boolean) || !!whole;
  const used = new Set(rows.map((r) => r.finalUrl));
  const free = suggestions.filter((s) => !used.has(s.finalUrl));
  const onSave = async () => {
    const r = await save({ organizationId, draftId: draft.id, sitelinks: toPayload(rows) });
    if (!r || !r.error) setEditing(false);
  };

  return (
    <div data-sitelinks className="mb-3 rounded-lg bg-gray-50 p-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-medium text-ink-900">Sitelinks <span className="font-normal text-gray-400">- {summaryLine(list)}</span></p>
        {editable && !editing && <button type="button" data-sitelinks-edit onClick={start} className="font-medium text-primary-600 hover:underline">{list.length ? 'Edit sitelinks' : 'Add sitelinks'}</button>}
      </div>
      {!editing && (
        <>
          {list.length === 0 && <p className="mt-1 text-gray-500">Extra links shown under the ad (About us, a category, a product). None could be made from your site's pages yet{editable ? ' - add some yourself.' : '.'}</p>}
          {list.length > 0 && (
            <ul className="mt-2 flex flex-col gap-2">
              {list.map((x) => (
                <li key={`${x.finalUrl}|${x.linkText}`} data-sitelink-item className="rounded-lg bg-white p-2">
                  <p className="text-sm text-ink-900"><span className="font-medium">{x.linkText}</span> <span className="ml-1 rounded bg-gray-100 px-1.5 py-0.5 text-[10px] text-gray-500">{kindLabel(x.kind)}</span>{x.edited && <span className="ml-1 text-[10px] text-gray-400">edited</span>}</p>
                  {x.description1 && <p className="text-gray-500">{x.description1} · {x.description2}</p>}
                  <p className="text-gray-500">Goes to <a href={safeHref(x.finalUrl)} target="_blank" rel="noreferrer noopener" className="break-all font-medium text-ink-900 underline decoration-gray-300">{shownLink(x.finalUrl)}</a>
                    {site && isOtherSite(x.finalUrl, site) && <span className="text-danger-500"> (a different site from the ad)</span>}</p>
                </li>
              ))}
            </ul>
          )}
          {list.length > 0 && editable && <p className="mt-2 text-gray-400">Proposed from your own products and pages. Nothing is sent to Google until you approve the campaign, and Google shows at most {LIMITS.MAX} at a time.</p>}
          {outcome && <p data-sitelinks-outcome className={`mt-2 rounded px-2 py-1 ${outcome.tone === 'ok' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'}`}>{outcome.text}</p>}
        </>
      )}
      {editing && (
        <div className="mt-2">
          <ul className="flex flex-col gap-2">{rows.map((r, i) => <Row key={r._k} row={r} index={i} onChange={change} onRemove={remove} />)}</ul>
          {rows.length === 0 && <p className="text-gray-500">No sitelinks. Add some below, or save to leave them off.</p>}
          {rows.length > 0 && rows.length < LIMITS.MIN && <p className="mt-1 text-amber-700">Google shows sitelinks only when there are at least {LIMITS.MIN}; one on its own is not created.</p>}
          {whole && <p data-sitelinks-problem className="mt-1 text-danger-500">{whole}</p>}
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {rows.length < LIMITS.MAX && free.length > 0 && (
              <select data-sitelink-add-page aria-label="Add a page from your site" value="" onChange={addSuggestion} className="rounded-lg border border-gray-200 px-2 py-1.5 text-xs">
                <option value="">Add a page from your site…</option>
                {free.map((s) => <option key={s.finalUrl} value={s.finalUrl}>{s.linkText} - {kindLabel(s.kind)} · {shownLink(s.finalUrl)}</option>)}
              </select>
            )}
            {rows.length < LIMITS.MAX && <button type="button" data-sitelink-add-own onClick={() => setRows((cur) => [...cur, keyed(blankRow())])} className="font-medium text-primary-600 hover:underline">Add my own</button>}
          </div>
          <FormError message={saveError?.data?.message || saveError?.data?.error?.message} />
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <button type="button" data-sitelinks-save disabled={saving || blocked} onClick={onSave} className="rounded-lg bg-primary-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-primary-700 disabled:opacity-50">{saving ? 'Saving…' : 'Save sitelinks'}</button>
            <button type="button" data-sitelinks-cancel onClick={() => setEditing(false)} className="text-gray-400 hover:text-gray-600">Cancel</button>
          </div>
        </div>
      )}
    </div>
  );
}
