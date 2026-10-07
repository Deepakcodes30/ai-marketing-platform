import { useState } from 'react';
import { useSelector } from 'react-redux';
import {
  useGetGoogleIntelligenceOverviewQuery,
  useGetGoogleSearchTermsQuery,
  useGetGoogleCreativeIntelligenceViewQuery,
  useGetGoogleProposalsQuery,
  useSyncGoogleIntelligenceMutation,
  useGenerateGoogleProposalsMutation,
  useApplyGoogleProposalMutation,
  useDismissGoogleProposalMutation,
} from '../store/api/googleIntelligenceApi';
import { useGetGoogleAdAccountsQuery } from '../store/api/googleAdsApi';
import AppLayout from '../components/layout/AppLayout';
import Button from '../components/common/Button';
import Notice from '../components/common/Notice';
import FormError from '../components/common/FormError';
import Spinner from '../components/common/Spinner';
import { useAuthGuard } from '../hooks/useAuthGuard';
import { useWorkspaceGuard } from '../hooks/useWorkspaceGuard';

const TABS = [['overview', 'Overview'], ['proposals', 'What to do'], ['terms', 'Search terms'], ['ads', 'Ads & headlines']];
const CLASS_STYLE = { WINNER: 'bg-emerald-50 text-emerald-700', PROMISING: 'bg-primary-50 text-primary-700', WASTE: 'bg-danger-50 text-danger-600', NEUTRAL: 'bg-gray-100 text-gray-600' };
const CLASS_LABEL = { WINNER: 'Winner', PROMISING: 'Promising', WASTE: 'Wasting money', NEUTRAL: 'Not enough data' };
const TYPE_TITLE = { ADD_KEYWORD: 'Add as a keyword', ADD_NEGATIVE: 'Block as a negative keyword', AD_COPY: 'Improve the ad copy', LANDING_PAGE: 'Review the landing page' };
const pct = (v) => (v == null ? '—' : `${Math.round(v * 100)}%`);
const fixed = (v, d = 1) => (v == null ? '—' : Number(v).toFixed(d));

function Badge({ cls, children }) {
  return <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${cls}`}>{children}</span>;
}

// Google withholds the search terms behind part of an account's traffic. Saying how much is part of being honest about every number on this page.
function CoverageBanner({ overview }) {
  const c = overview.summary.coverage;
  return (
    <div className={`rounded-lg p-3 text-xs ${overview.summary.lowCoverage ? 'bg-amber-50 text-amber-700' : 'bg-gray-50 text-gray-600'}`}>
      <p>
        <b>{c == null ? 'Coverage unknown' : `Google reports the search terms behind ${pct(c)} of your clicks.`}</b>{' '}
        {overview.summary.lowCoverage ? 'That is low - treat what follows as a sample, not the whole picture. ' : ''}
        {overview.note} Figures cover the last {overview.windowDays} days.
      </p>
    </div>
  );
}

function TermRows({ rows, currency }) {
  if (!rows.length) return <p className="text-xs text-gray-500">Nothing here yet.</p>;
  const money = (v) => (v == null ? '—' : new Intl.NumberFormat(undefined, { style: 'currency', currency: currency || 'USD' }).format(v));
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-xs">
        <thead className="text-gray-500">
          <tr><th className="py-1 pr-3">Search</th><th className="pr-3">Ad group</th><th className="pr-3">Clicks</th><th className="pr-3">Cost</th><th className="pr-3">Conv.</th><th className="pr-3">Cost / conv.</th><th /></tr>
        </thead>
        <tbody>
          {rows.map((t, i) => (
            <tr key={`${t.term}-${i}`} className="border-t border-gray-100 text-ink-900">
              <td className="py-1.5 pr-3 font-medium">{t.term}{['ADDED', 'ADDED_EXCLUDED'].includes(t.status) && <span className="ml-1 text-gray-400">(already a keyword)</span>}</td>
              <td className="pr-3">{t.adGroupName}</td><td className="pr-3">{t.clicks}</td><td className="pr-3">{money(t.cost)}</td><td className="pr-3">{fixed(t.conversions, 1)}</td><td className="pr-3">{money(t.cpa)}</td>
              <td><Badge cls={CLASS_STYLE[t.class]}>{CLASS_LABEL[t.class]}</Badge></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ProposalCard({ p, currency, onApply, onDismiss, busy }) {
  const e = p.evidence || {};
  const pl = p.payload || {};
  const money = (v) => (v == null ? '—' : new Intl.NumberFormat(undefined, { style: 'currency', currency: currency || 'USD' }).format(v));
  const isChange = p.type === 'ADD_KEYWORD' || p.type === 'ADD_NEGATIVE';
  return (
    <div className="rounded-lg border border-gray-200 bg-white p-3">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-sm font-medium text-ink-900">{TYPE_TITLE[p.type]}</p>
        {pl.confidence && <Badge cls={pl.confidence === 'high' ? 'bg-emerald-50 text-emerald-700' : 'bg-gray-100 text-gray-600'}>{pl.confidence} confidence</Badge>}
        {p.status === 'failed' && <Badge cls="bg-danger-50 text-danger-600">failed</Badge>}
        <span className="text-xs text-gray-500">in {p.adGroup?.name || pl.adGroupName}</span>
      </div>
      {p.type === 'ADD_KEYWORD' && (
        <p className="mt-1 text-sm text-ink-900">
          Add <b>[{pl.text}]</b> (exact match). Searched {e.clicks} times in {e.windowDays} days, {fixed(e.conversions, 1)} conversions at {money(e.cpa)} each
          {e.adGroupCpa != null ? ` (this ad group usually pays ${money(e.adGroupCpa)})` : ''}.
        </p>
      )}
      {p.type === 'ADD_NEGATIVE' && (
        <p className="mt-1 text-sm text-ink-900">
          Block the exact search <b>[{pl.text}]</b>. {e.clicks} clicks cost {money(e.cost)} and produced no conversions. Only this exact search is blocked, only in this ad group.
        </p>
      )}
      {p.type === 'AD_COPY' && pl.kind === 'GAP' && (
        <div className="mt-1 text-sm text-ink-900">
          <p>Searches that converted use words your ads never say: <b>{pl.missingWords.join(', ')}</b>.</p>
          <p className="text-xs text-gray-500">Examples: {pl.winningTerms.slice(0, 4).join(' · ')}</p>
          {pl.suggestions?.length > 0 && <ul className="mt-1 list-disc pl-5 text-xs">{pl.suggestions.map((s) => <li key={s}>{s}</li>)}</ul>}
        </div>
      )}
      {p.type === 'AD_COPY' && pl.kind === 'REPLACE_LOW' && (
        <div className="mt-1 text-sm text-ink-900">
          <p>Google rates these {pl.fieldType === 'HEADLINE' ? 'headlines' : 'descriptions'} LOW even though they have run enough to judge:</p>
          <ul className="list-disc pl-5 text-xs">{pl.replace.map((r) => <li key={r.text}>{r.text} <span className="text-gray-400">({r.impressions} impressions, {fixed(r.ctr, 1)}% CTR)</span></li>)}</ul>
          {pl.suggestions?.length > 0 && (<><p className="mt-1 text-xs text-gray-500">Suggested replacements:</p><ul className="list-disc pl-5 text-xs">{pl.suggestions.map((s) => <li key={s}>{s}</li>)}</ul></>)}
        </div>
      )}
      {p.type === 'LANDING_PAGE' && (
        <div className="mt-1 text-sm text-ink-900">
          <p><b>{pl.currentUrl}</b> got {e.clicks} clicks ({money(e.cost)}) and no conversions, while this ad group converted {fixed(e.adGroupConversions, 1)} times elsewhere.</p>
          {pl.recommendedUrl ? <p className="text-xs text-gray-600">A better match for the searches that convert: <b>{pl.recommendedUrl}</b> - {pl.reason}</p> : <p className="text-xs text-gray-500">No clearly better page is known - review this one.</p>}
        </div>
      )}
      {(pl.warnings || []).map((w) => <p key={w} className="mt-1 rounded bg-amber-50 p-2 text-xs text-amber-700">{w}</p>)}
      {p.status === 'failed' && p.error && <p className="mt-1 text-xs text-danger-600">{p.error}</p>}
      <div className="mt-2 flex flex-wrap items-center gap-3">
        {isChange && (
          <Button type="button" isLoading={busy} disabled={pl.appliable === false} onClick={() => onApply(p)}>
            Apply to my campaign
          </Button>
        )}
        <button type="button" className="text-xs text-gray-500" onClick={() => onDismiss(p)}>{isChange ? 'Dismiss' : 'Done / dismiss'}</button>
        {!isChange && <span className="text-xs text-gray-400">Advice only - nothing is changed automatically.</span>}
      </div>
    </div>
  );
}

export default function GoogleIntelligencePage() {
  const { isLoading: authLoading } = useAuthGuard();
  const { isLoading: workspaceLoading } = useWorkspaceGuard();
  const organizationId = useSelector((state) => state.workspace.activeOrganizationId);
  const [tab, setTab] = useState('overview');
  const [chosenAccount, setChosenAccount] = useState(null);
  const [termClass, setTermClass] = useState('');
  const [generated, setGenerated] = useState(null);
  const [actionError, setActionError] = useState(null);

  const { data: accountsData } = useGetGoogleAdAccountsQuery(organizationId, { skip: !organizationId });
  const accounts = accountsData?.adAccounts || [];
  const account = accounts.find((a) => a.id === chosenAccount) || accounts[0];
  const adAccountId = account?.id;
  const skip = !organizationId || !adAccountId;

  const { data: overview, isLoading: overviewLoading, error: overviewError } = useGetGoogleIntelligenceOverviewQuery({ organizationId, adAccountId }, { skip });
  const { data: proposalsData } = useGetGoogleProposalsQuery({ organizationId, adAccountId }, { skip });
  const { data: termsData } = useGetGoogleSearchTermsQuery({ organizationId, adAccountId, cls: termClass }, { skip: skip || tab !== 'terms' });
  const { data: creatives } = useGetGoogleCreativeIntelligenceViewQuery({ organizationId, adAccountId }, { skip: skip || tab !== 'ads' });
  const [sync, { isLoading: syncing }] = useSyncGoogleIntelligenceMutation();
  const [generate, { isLoading: generating }] = useGenerateGoogleProposalsMutation();
  const [apply, { isLoading: applying }] = useApplyGoogleProposalMutation();
  const [dismiss] = useDismissGoogleProposalMutation();

  if (authLoading || workspaceLoading) return <AppLayout><Spinner /></AppLayout>;
  const proposals = proposalsData?.proposals || [];
  const run = async (fn, args) => { setActionError(null); const r = await fn(args); if (r.error) setActionError(r.error.data?.message || 'That did not work.'); return r; };
  const handleApply = (p) => {
    const what = p.type === 'ADD_KEYWORD' ? `add the exact keyword [${p.payload.text}] to "${p.adGroup?.name}"` : `block the exact search [${p.payload.text}] in "${p.adGroup?.name}"`;
    if (window.confirm(`This changes your LIVE Google Ads campaign: ${what}. It takes effect immediately. Continue?`)) run(apply, { organizationId, proposalId: p.id });
  };

  return (
    <AppLayout>
      <div className="mx-auto flex max-w-5xl flex-col gap-4 p-4">
        <div>
          <h1 className="text-xl font-semibold text-ink-900">Google Search Intelligence</h1>
          <p className="text-sm text-gray-500">What people actually searched after you launched, what it cost, and what it converted - turned into things to do. Nothing changes your live campaign until you approve it.</p>
        </div>
        {accounts.length === 0 && <Notice message="Connect a Google Ads account first (Google Campaigns)." />}
        {accounts.length > 1 && (
          <select className="w-fit rounded-lg border border-gray-200 p-2 text-sm" value={adAccountId} onChange={(e) => setChosenAccount(Number(e.target.value))}>
            {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        )}
        <div className="flex flex-wrap gap-2 border-b border-gray-200">
          {TABS.map(([key, label]) => (
            <button key={key} type="button" onClick={() => setTab(key)} className={`px-3 py-2 text-sm ${tab === key ? 'border-b-2 border-primary-600 font-medium text-primary-700' : 'text-gray-500'}`}>
              {label}{key === 'proposals' && proposals.length > 0 ? ` (${proposals.length})` : ''}
            </button>
          ))}
        </div>
        <FormError message={actionError || overviewError?.data?.message} />
        {overviewLoading && <Spinner />}

        {tab === 'overview' && overview && (
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" isLoading={syncing} onClick={() => run(sync, { organizationId, adAccountId })}>Refresh data from Google</Button>
              <Button type="button" isLoading={generating} disabled={!overview.hasData} onClick={async () => { const r = await run(generate, { organizationId, adAccountId }); if (r.data) { setGenerated(r.data); setTab('proposals'); } }}>Find opportunities</Button>
              <span className="text-xs text-gray-500">{overview.lastSyncedAt ? `Data from ${new Date(overview.lastSyncedAt).toLocaleString()}` : 'Not synced yet'}</span>
            </div>
            {!overview.hasData ? <Notice message="No search-term data yet. It appears after a Search campaign has been running and collecting clicks - use Refresh data from Google." /> : (
              <>
                <CoverageBanner overview={overview} />
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {['WINNER', 'PROMISING', 'WASTE', 'NEUTRAL'].map((c) => (
                    <div key={c} className="rounded-lg bg-gray-50 p-3"><Badge cls={CLASS_STYLE[c]}>{CLASS_LABEL[c]}</Badge><p className="mt-1 text-2xl font-semibold text-ink-900">{overview.summary.counts[c]}</p></div>
                  ))}
                </div>
                <p className="text-sm text-ink-900">Searches that cost money and never converted: <b>{new Intl.NumberFormat(undefined, { style: 'currency', currency: account?.currencyCode || 'USD' }).format(overview.summary.wastedCost)}</b></p>
                <div><p className="mb-1 text-sm font-medium text-ink-900">Top winning searches</p><TermRows rows={overview.topWinners} currency={account?.currencyCode} /></div>
                <div><p className="mb-1 text-sm font-medium text-ink-900">Most expensive searches that never converted</p><TermRows rows={overview.topWaste} currency={account?.currencyCode} /></div>
                <div>
                  <p className="mb-1 text-sm font-medium text-ink-900">Coverage by ad group</p>
                  {overview.coveragePerAdGroup.map((g) => <p key={g.adGroupRef} className="text-xs text-gray-600">{g.name}: {g.coverage == null ? 'no clicks yet' : `${pct(g.coverage)} of ${g.clicks} clicks visible in search terms`}</p>)}
                </div>
              </>
            )}
          </div>
        )}

        {tab === 'proposals' && (
          <div className="flex flex-col gap-3">
            <Button type="button" isLoading={generating} onClick={async () => { const r = await run(generate, { organizationId, adAccountId }); if (r.data) setGenerated(r.data); }}>Find opportunities</Button>
            {generated && (
              <div className="rounded-lg bg-gray-50 p-3 text-xs text-gray-600">
                <p>Found {generated.created} new and refreshed {generated.updated}{generated.stale ? `; ${generated.stale} no longer supported by the data` : ''}.</p>
                {!generated.liveTargetingRead && <p className="mt-1 text-amber-700">Your current keywords couldn't be read from Google, so no negative keywords were suggested - they can't be checked safely without them.</p>}
                {generated.withheld > 0 && (
                  <details className="mt-1"><summary className="cursor-pointer">{generated.withheld} searches were deliberately held back - why</summary>
                    <ul className="mt-1 list-disc pl-5">{generated.withheldDetail.map((w, i) => <li key={i}><b>{w.text}</b> ({TYPE_TITLE[w.type]}): {w.reasons.join(' ')}</li>)}</ul>
                  </details>
                )}
              </div>
            )}
            {proposals.length === 0 && <Notice message="Nothing waiting for a decision. Use Find opportunities after your campaign has collected data." />}
            {['ADD_KEYWORD', 'ADD_NEGATIVE', 'AD_COPY', 'LANDING_PAGE'].map((type) => {
              const list = proposals.filter((p) => p.type === type);
              if (!list.length) return null;
              return (
                <div key={type} className="flex flex-col gap-2">
                  <p className="text-sm font-medium text-ink-900">{TYPE_TITLE[type]} ({list.length})</p>
                  {list.map((p) => <ProposalCard key={p.id} p={p} currency={account?.currencyCode} busy={applying} onApply={handleApply} onDismiss={(x) => run(dismiss, { organizationId, proposalId: x.id })} />)}
                </div>
              );
            })}
          </div>
        )}

        {tab === 'terms' && (
          <div className="flex flex-col gap-2">
            <select className="w-fit rounded-lg border border-gray-200 p-2 text-sm" value={termClass} onChange={(e) => setTermClass(e.target.value)}>
              <option value="">All searches</option>
              {Object.entries(CLASS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
            <TermRows rows={termsData?.terms || []} currency={account?.currencyCode} />
          </div>
        )}

        {tab === 'ads' && creatives && (
          <div className="flex flex-col gap-4">
            <p className="text-xs text-gray-500">{creatives.note}</p>
            <div>
              <p className="mb-1 text-sm font-medium text-ink-900">Which ad is winning - inside each ad group</p>
              {creatives.adComparisons.length === 0 && <p className="text-xs text-gray-500">No ad group has two or more ads with data yet.</p>}
              {creatives.adComparisons.map((g) => (
                <div key={g.adGroupRef} className="mb-2 rounded-lg bg-gray-50 p-3">
                  <p className="text-sm font-medium text-ink-900">{g.adGroupName}</p>
                  <p className="text-xs text-gray-600">{g.note}</p>
                  <table className="mt-1 w-full text-left text-xs"><thead className="text-gray-500"><tr><th>Ad</th><th>Impr.</th><th>CTR</th><th>Conv. rate</th><th>Cost / conv.</th><th>Return</th></tr></thead>
                    <tbody>{g.ads.map((a) => <tr key={a.googleAdRef} className="border-t border-gray-100"><td className="py-1">{a.adName} {g.leaderAdRef === a.googleAdRef && <Badge cls="bg-emerald-50 text-emerald-700">leader</Badge>}</td><td>{a.impressions}</td><td>{fixed(a.ctr)}%</td><td>{fixed(a.convRate)}%</td><td>{fixed(a.cpa, 2)}</td><td>{fixed(a.roas, 2)}</td></tr>)}</tbody>
                  </table>
                </div>
              ))}
            </div>
            <div>
              <p className="mb-1 text-sm font-medium text-ink-900">Headlines - with Google&apos;s own rating of each</p>
              <table className="w-full text-left text-xs"><thead className="text-gray-500"><tr><th>Headline</th><th>Best</th><th>Good</th><th>Low</th><th>Learning</th><th>Ads</th><th>Impr.</th><th>CTR</th></tr></thead>
                <tbody>{creatives.headlines.map((h) => <tr key={h.text} className="border-t border-gray-100"><td className="py-1 font-medium text-ink-900">{h.text}</td><td>{h.labels.BEST}</td><td>{h.labels.GOOD}</td><td>{h.labels.LOW}</td><td>{h.labels.LEARNING}</td><td>{h.ads}</td><td>{h.impressions}</td><td>{fixed(h.ctr)}%</td></tr>)}</tbody>
              </table>
            </div>
            {creatives.patterns.length > 0 && (
              <div>
                <p className="mb-1 text-sm font-medium text-ink-900">Patterns in this account</p>
                <ul className="list-disc pl-5 text-xs text-ink-900">{creatives.patterns.map((p) => <li key={`${p.fieldType}-${p.feature}`}>{p.label} are rated best {p.direction === 'more' ? 'more' : 'less'} often: {p.with.bestShare}% of {p.with.n} vs {p.without.bestShare}% of {p.without.n}.</li>)}</ul>
                <p className="mt-1 text-xs text-gray-500">{creatives.patternCaveat}</p>
              </div>
            )}
          </div>
        )}
      </div>
    </AppLayout>
  );
}
