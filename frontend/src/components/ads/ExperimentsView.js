import { useState } from 'react';
import { useSelector } from 'react-redux';
import {
  useGetExperimentsQuery,
  useGetExperimentSuggestionsQuery,
  useCreateExperimentMutation,
  useStartExperimentMutation,
  useStopExperimentMutation,
  useEvaluateExperimentMutation,
} from '../../store/api/experimentApi';
import { useGetMetaCampaignsQuery, useGetMetaCampaignQuery } from '../../store/api/metaAdsApi';
import { useGetGoogleCampaignsQuery, useGetGoogleCampaignAdGroupsQuery } from '../../store/api/googleAdsApi';
import Notice from '../common/Notice';
import FormError from '../common/FormError';
import { Skeleton, ErrorState, EmptyState } from '../common/states';
import Advanced from '../common/Advanced';
import { RULE_FIELDS, ruleLabel, ruleHelp, defaultsFor, rulesPayload, rulesChanged, rulesProblem, rulesSummary } from '../../utils/experimentRules';

const STATUS_STYLES = {
  draft: 'bg-gray-100 text-gray-600',
  running: 'bg-blue-50 text-blue-700',
  concluded: 'bg-emerald-50 text-emerald-700',
  stopped: 'bg-gray-100 text-gray-400',
};
const OUTCOME_TEXT = { winner: 'Winner found', control_holds: 'Control holds', inconclusive: 'Inconclusive - nothing claimed' };
const METRIC_OPTIONS = [
  { value: 'ctr', label: 'Click-through rate' },
  { value: 'cvr', label: 'Conversion rate (per click)' },
  { value: 'cpa', label: 'Conversions per spend' },
];
const DIMENSIONS = ['hook', 'cta', 'angle', 'format', 'audience', 'emotion', 'offer'];
const pct = (x) => `${(x * 100).toFixed(2)}%`;
const errText = (e) => e?.data?.error?.message || e?.data?.message || e?.message || 'Something went wrong.';

function ExperimentCard({ experiment: e, organizationId, metrics }) {
  const [start, startState] = useStartExperimentMutation();
  const [stop, stopState] = useStopExperimentMutation();
  const [evaluate, evalState] = useEvaluateExperimentMutation();
  const ev = e.evaluation;
  const error = startState.error || stopState.error || evalState.error;
  const args = { organizationId, experimentId: e.id };
  const rows = ev?.variants || [];

  return (
    <div className="rounded-2xl bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-display text-base font-semibold text-ink-900">{e.name}</h3>
          <p className="mt-0.5 text-xs text-gray-500">{e.platform === 'google' ? 'Google Ads' : 'Meta'} · Testing <b>{e.dimension}</b> · decided by {METRIC_OPTIONS.find((m) => m.value === e.metric)?.label.toLowerCase()}</p>
        </div>
        <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${STATUS_STYLES[e.status]}`}>{e.status === 'concluded' ? OUTCOME_TEXT[e.outcome] || 'Concluded' : e.status}</span>
      </div>
      <p className="mt-2 text-sm text-gray-700">{e.hypothesis}</p>
      {rulesSummary(e, metrics) && <p data-experiment-rules className="mt-1 text-xs text-gray-400">{rulesSummary(e, metrics)}</p>}

      {ev && (
        <div className="mt-3">
          <p className="text-sm text-ink-900">{ev.summary}</p>
          {rows.length > 0 && (
            <div className="mt-2 overflow-x-auto">
              <table className="w-full text-left text-xs text-gray-700">
                <thead><tr className="text-gray-400"><th className="py-1 pr-3 font-medium">Variant</th><th className="py-1 pr-3 font-medium">Impressions</th><th className="py-1 pr-3 font-medium">Clicks</th><th className="py-1 pr-3 font-medium">Conversions</th><th className="py-1 font-medium">Rate</th></tr></thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id} className="border-t border-gray-100">
                      <td className="py-1.5 pr-3 font-medium text-ink-900">{r.label} <span className="font-normal text-gray-400">({r.value}{r.isControl ? ', control' : ''})</span>{e.winnerVariantId === r.id && <span className="ml-1 rounded bg-emerald-50 px-1.5 text-emerald-700">winner</span>}</td>
                      <td className="py-1.5 pr-3">{r.impressions.toLocaleString()}</td>
                      <td className="py-1.5 pr-3">{r.clicks.toLocaleString()}</td>
                      <td className="py-1.5 pr-3">{r.conversions.toLocaleString()}</td>
                      <td className="py-1.5">{e.metric === 'cpa' ? r.rate.toFixed(4) : pct(r.rate)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {e.status === 'running' && ev.needs && (
            <ul className="mt-2 grid gap-x-6 gap-y-0.5 text-xs text-gray-600 sm:grid-cols-2">
              {ev.needs.map((n) => (<li key={n.key}>{n.met ? '✓' : '○'} {n.label}: {Number(n.have).toLocaleString()} of {Number(n.need).toLocaleString()}</li>))}
            </ul>
          )}
        </div>
      )}
      {e.status === 'running' && (
        <p className="mt-3 rounded-lg bg-blue-50 px-3 py-2 text-xs text-blue-800">
          While this runs, the optimizer will not change this campaign (budget, pausing, replacing ads) so the result stays clean. It ends by {new Date(e.plannedEnd).toLocaleDateString()} at the latest.
        </p>
      )}
      {e.status === 'concluded' && e.outcome === 'inconclusive' && <p className="mt-2 text-xs text-gray-500">Nothing was added to the learning ledger: an inconclusive test proves nothing either way.</p>}
      {e.status === 'concluded' && ['winner', 'control_holds'].includes(e.outcome) && <p className="mt-2 text-xs text-emerald-700">The result was added to the Learning Loop and will guide the next campaign.</p>}

      <FormError message={error ? errText(error) : null} />
      <div className="mt-3 flex gap-2">
        {e.status === 'draft' && <button type="button" disabled={startState.isLoading} onClick={() => start(args)} className="rounded-lg bg-primary-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-primary-700 disabled:opacity-50">Start experiment</button>}
        {e.status === 'running' && <button type="button" disabled={evalState.isLoading} onClick={() => evaluate(args)} className="rounded-lg bg-gray-100 px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-200 disabled:opacity-50">{evalState.isLoading ? 'Checking…' : 'Check results now'}</button>}
        {['draft', 'running'].includes(e.status) && <button type="button" disabled={stopState.isLoading} onClick={() => stop(args)} className="rounded-lg px-3 py-1.5 text-xs font-medium text-danger-600 hover:bg-danger-50 disabled:opacity-50">Stop without a result</button>}
      </div>
    </div>
  );
}

function NewExperiment({ organizationId, onDone, seed }) {
  const [create, { isLoading, error }] = useCreateExperimentMutation();
  const listInfo = useGetExperimentsQuery(organizationId, { skip: !organizationId }).data; // the server's defaults and lowest allowed values for the rules
  const [rules, setRules] = useState({ minDays: '', maxDays: '', minImpressions: '', minEvents: '' }); // blank = the server's default for the deciding metric
  const [platform, setPlatform] = useState(seed?.platform === 'google' ? 'google' : 'meta');
  const isGoogle = platform === 'google';
  const { data: metaData } = useGetMetaCampaignsQuery(organizationId, { skip: !organizationId || isGoogle });
  const { data: googleData } = useGetGoogleCampaignsQuery(organizationId, { skip: !organizationId || !isGoogle });
  const campaignsData = isGoogle ? googleData : metaData;
  const [campaignId, setCampaignId] = useState('');
  const { data: detail } = useGetMetaCampaignQuery({ organizationId, campaignId }, { skip: !campaignId || isGoogle });
  const { data: groupData } = useGetGoogleCampaignAdGroupsQuery({ organizationId, campaignId }, { skip: !campaignId || !isGoogle });
  const [adSetId, setAdSetId] = useState('');
  const [picked, setPicked] = useState([]); // [{ adId, label, value }] in order; the first is the control
  const [form, setForm] = useState({ name: seed ? `Test: ${seed.dimension} "${seed.value}"` : '', hypothesis: seed ? `${seed.value} (${seed.dimension}) performs better than the current approach. Seen once in past results: ${seed.claim}` : '', dimension: seed?.dimension || 'hook', metric: 'ctr' });
  const campaign = detail?.campaign || detail;
  const adSets = isGoogle ? (groupData?.adGroups || []) : (campaign?.adSets || []);
  const unit = isGoogle ? 'ad group' : 'ad set';
  const adSet = adSets.find((a) => String(a.id) === String(adSetId));
  const toggle = (ad) => setPicked((p) => (p.some((x) => x.adId === ad.id) ? p.filter((x) => x.adId !== ad.id) : [...p, { adId: ad.id, label: ad.name || `Ad ${ad.id}`, value: '' }]));
  const set = (k) => (ev) => setForm((f) => ({ ...f, [k]: ev.target.value }));
  const ruleOpts = { metric: form.metric, defaults: listInfo?.defaults, limits: listInfo?.limits, metrics: listInfo?.metrics };
  const ruleProblem = rulesProblem(rules, ruleOpts);
  const ready = form.name && form.hypothesis && form.dimension && picked.length >= 2 && picked.every((p) => p.value.trim()) && !ruleProblem;

  const submit = async (ev) => {
    ev.preventDefault();
    const r = await create({ organizationId, ...form, ...rulesPayload(rules), platform, variants: picked.map((p) => ({ adId: p.adId, label: p.label, value: p.value })) });
    if (!r.error) onDone();
  };
  const input = 'w-full rounded-lg border border-gray-200 px-3 py-2 text-sm';
  return (
    <form onSubmit={submit} className="mt-4 rounded-2xl bg-white p-5 shadow-sm">
      <h2 className="font-display text-lg font-semibold text-ink-900">New experiment</h2>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <label className="text-xs text-gray-500">Name<input className={input} value={form.name} onChange={set('name')} placeholder="Question hook vs statement hook" /></label>
        <label className="text-xs text-gray-500">The one thing being tested
          <input className={input} list="dims" value={form.dimension} onChange={set('dimension')} /><datalist id="dims">{DIMENSIONS.map((d) => <option key={d} value={d} />)}</datalist>
        </label>
        <label className="text-xs text-gray-500 sm:col-span-2">Hypothesis<textarea className={input} rows={2} value={form.hypothesis} onChange={set('hypothesis')} placeholder="A question hook gets more clicks than a statement hook for this audience." /></label>
        <label className="text-xs text-gray-500">Deciding metric (fixed before you see any data)
          <select className={input} value={form.metric} onChange={set('metric')}>{METRIC_OPTIONS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}</select>
        </label>
        <label className="text-xs text-gray-500">Platform
          <select className={input} value={platform} onChange={(ev) => { setPlatform(ev.target.value); setCampaignId(''); setAdSetId(''); setPicked([]); }}>
            <option value="meta">Meta</option><option value="google">Google Ads</option>
          </select>
        </label>
        <label className="text-xs text-gray-500">Campaign
          <select className={input} value={campaignId} onChange={(ev) => { setCampaignId(ev.target.value); setAdSetId(''); setPicked([]); }}>
            <option value="">Choose a campaign…</option>{(campaignsData?.campaigns || []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
        {campaignId && (
          <label className="text-xs text-gray-500">{unit === 'ad group' ? 'Ad group' : 'Ad set'} (all variants must share one, so the test is fair)
            <select className={input} value={adSetId} onChange={(ev) => { setAdSetId(ev.target.value); setPicked([]); }}>
              <option value="">Choose an {unit}…</option>{adSets.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </label>
        )}
      </div>
      {adSet && (
        <div className="mt-4">
          <p className="text-xs text-gray-500">Pick the ads to compare. The first one you pick is the <b>control</b>. Give each its {form.dimension || 'value'}.</p>
          <div className="mt-2 flex flex-col gap-2">
            {(adSet.ads || []).map((ad) => {
              const idx = picked.findIndex((p) => p.adId === ad.id);
              return (
                <div key={ad.id} className="flex items-center gap-3 rounded-lg border border-gray-200 px-3 py-2">
                  <input type="checkbox" checked={idx >= 0} onChange={() => toggle(ad)} />
                  <span className="min-w-0 flex-1 truncate text-sm text-ink-900">{ad.name || `Ad ${ad.id}`}{idx === 0 && <span className="ml-2 rounded bg-gray-100 px-1.5 text-[11px] text-gray-600">control</span>}</span>
                  {idx >= 0 && <input className="w-48 rounded border border-gray-200 px-2 py-1 text-xs" placeholder={`this ad's ${form.dimension}`} value={picked[idx].value} onChange={(ev) => setPicked((p) => p.map((x, i) => (i === idx ? { ...x, value: ev.target.value } : x)))} />}
                </div>
              );
            })}
          </div>
        </div>
      )}
      <Advanced id="experiment-rules" label="When the test ends" changed={rulesChanged(rules)} forceOpen={!!ruleProblem}>
        <div id="experiment-rules-fields" className="mt-3 grid gap-3 sm:grid-cols-2">
          {RULE_FIELDS.map((f) => {
            const d = defaultsFor(form.metric, listInfo?.defaults)[f.key];
            return (
              <label key={f.key} className="text-xs text-gray-500">{ruleLabel(f, form.metric, listInfo?.metrics)}
                <input type="number" min="1" step="1" inputMode="numeric" data-rule={f.key} className={input} value={rules[f.key]} placeholder={d != null ? `${d} (usual)` : ''} onChange={(ev) => setRules((r) => ({ ...r, [f.key]: ev.target.value }))} />
                <span className="mt-0.5 block text-[11px] text-gray-400">{ruleHelp(f, form.metric, listInfo?.metrics)}</span>
              </label>
            );
          })}
        </div>
        <p className="mt-2 text-xs text-gray-400">Leave a box empty to use the usual value for this metric. Each ad must reach these amounts before a winner can be called; a stricter test takes longer but is harder to fool.</p>
        {ruleProblem && <p id="experiment-rules-problem" className="mt-2 text-xs text-danger-500">{ruleProblem}</p>}
      </Advanced>
      <FormError message={error ? errText(error) : null} />
      <button type="submit" disabled={!ready || isLoading} className="mt-4 rounded-lg bg-primary-600 px-4 py-2 text-sm font-medium text-white hover:bg-primary-700 disabled:opacity-50">{isLoading ? 'Creating…' : 'Create draft'}</button>
    </form>
  );
}

// The Experiments workspace (moved out of its own page in Step 16). Experiments compare ads inside a Meta or Google campaign, so they live under Ads. Everything here is the
// previous page unchanged - same endpoints, same rules - except that a failed list now says so and offers "Try again" instead of leaving a spinner.
export default function ExperimentsView() {
  const organizationId = useSelector((state) => state.workspace.activeOrganizationId);
  const list = useGetExperimentsQuery(organizationId, { skip: !organizationId });
  const [adding, setAdding] = useState(false);
  const [seed, setSeed] = useState(null);
  const { data: sugg } = useGetExperimentSuggestionsQuery(organizationId, { skip: !organizationId });
  const experiments = list.data?.experiments || [];
  const open = experiments.filter((e) => ['draft', 'running'].includes(e.status));
  const done = experiments.filter((e) => !['draft', 'running'].includes(e.status));

  return (
    <div id="experiments">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Notice message="A running experiment owns its campaign: the optimizer will not change the budget, pause ads or replace creatives there until the test concludes. A test that ends without a real difference is recorded as inconclusive and teaches nothing." />
        <button type="button" id="experiment-new" onClick={() => { setSeed(null); setAdding((v) => !v); }} className="shrink-0 rounded-lg bg-primary-600 px-4 py-2 text-sm font-medium text-white hover:bg-primary-700">{adding ? 'Close' : 'New experiment'}</button>
      </div>
      {(sugg?.suggestions || []).length > 0 && (
        <div id="experiment-ideas" className="mt-4 rounded-2xl bg-white p-5 shadow-sm">
          <h2 className="font-display text-base font-semibold text-ink-900">Worth testing next</h2>
          <p className="mt-0.5 text-xs text-gray-500">Seen once in your own results, so only a hypothesis so far. A controlled test would settle it.</p>
          <ul className="mt-2 flex flex-col gap-2">
            {sugg.suggestions.map((s) => (
              <li key={s.learningId} className="flex items-center justify-between gap-3 text-sm text-gray-700">
                <span className="min-w-0 flex-1">{s.platform ? <span className="mr-2 rounded bg-gray-100 px-1.5 text-[11px] text-gray-600">{s.platform === 'google' ? 'Google' : 'Meta'}</span> : null}{s.claim}</span>
                <button type="button" onClick={() => { setSeed(s); setAdding(true); }} className="shrink-0 rounded-lg bg-gray-100 px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-200">Test this</button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {adding && <NewExperiment key={seed?.learningId || 'blank'} organizationId={organizationId} seed={seed} onDone={() => { setAdding(false); setSeed(null); }} />}

      {list.isLoading ? <div className="mt-6"><Skeleton lines={3} /></div> : list.isError ? (
        <div className="mt-6"><ErrorState error={list.error} onRetry={() => list.refetch()} /></div>
      ) : (
        <>
          <div id="experiment-open" className="mt-6 flex flex-col gap-3">
            {open.map((e) => <ExperimentCard key={e.id} experiment={e} organizationId={organizationId} metrics={list.data?.metrics} />)}
            {experiments.length === 0 && <EmptyState action={{ label: 'New experiment', onClick: () => { setSeed(null); setAdding(true); } }}>No experiments yet.</EmptyState>}
          </div>
          {done.length > 0 && (
            <div id="experiment-done">
              <h2 className="mb-3 mt-8 font-display text-lg font-semibold text-ink-900">Finished</h2>
              <div className="flex flex-col gap-3">{done.map((e) => <ExperimentCard key={e.id} experiment={e} organizationId={organizationId} metrics={list.data?.metrics} />)}</div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
