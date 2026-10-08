import { useState } from 'react';
import { useSelector } from 'react-redux';
import { useGetContentDnaQuery, useGetContentDnaPostsQuery, useRefreshContentDnaMutation, useImportContentDnaMutation } from '../../store/api/contentDnaApi';
import AppLayout from '../../components/layout/AppLayout';
import Button from '../../components/common/Button';
import FormError from '../../components/common/FormError';
import Notice from '../../components/common/Notice';
import Spinner from '../../components/common/Spinner';
import { useAuthGuard } from '../../hooks/useAuthGuard';
import { useWorkspaceGuard } from '../../hooks/useWorkspaceGuard';

const LABELS = {
  hookAngle: 'Hook style', visualFraming: 'Visual framing', layout: 'Carousel style', slideBand: 'Carousel length', format: 'Format', ctaCategory: 'Call to action',
  offerType: 'Offer', captionLength: 'Caption length', colorFamily: 'Colour palette', funnelStage: 'Funnel stage', product: 'Product', audience: 'Audience', pillar: 'Content pillar',
  productPresence: 'Product in picture', peoplePresence: 'People in picture', setting: 'Setting shown', visualStyle: 'Visual style', textDensity: 'Text in picture', composition: 'Composition',
  cameraAngle: 'Camera angle', shotDistance: 'Shot distance', backgroundTone: 'Background', dominantColor: 'Dominant colour',
};
// what a vision model SEES in the picture, as opposed to what the brief planned
const SEEN = ['productPresence', 'peoplePresence', 'setting', 'visualStyle', 'textDensity', 'composition', 'cameraAngle', 'shotDistance', 'backgroundTone', 'dominantColor'];
const STATUS_STYLE = {
  confirmed: 'bg-green-100 text-green-800', supported: 'bg-blue-100 text-blue-800', hypothesis: 'bg-gray-100 text-gray-600', contradicted: 'bg-red-100 text-red-700', retired: 'bg-gray-100 text-gray-400',
};
const STATUS_TEXT = {
  confirmed: 'Seen again in later periods', supported: 'Steering new content', hypothesis: 'Seen once: only worth testing', contradicted: 'Stopped working: not used', retired: 'Not seen lately: not used',
};
const nice = (v) => String(v).replace(/_/g, ' ');
const pct = (v) => (v === null || v === undefined ? '—' : `${(v * 100).toFixed(1)}%`);
const VERDICT = { worked: 'Works better', failed: 'Works worse', typical: 'About typical', too_few: 'Too few posts' };
const VERDICT_STYLE = { worked: 'text-green-700', failed: 'text-red-700', typical: 'text-gray-500', too_few: 'text-gray-400' };

export default function ContentDnaPage() {
  const { isLoading: authLoading } = useAuthGuard();
  const { isLoading: workspaceLoading } = useWorkspaceGuard();
  const organizationId = useSelector((state) => state.workspace.activeOrganizationId);
  const [notice, setNotice] = useState('');

  const { data, isLoading, error } = useGetContentDnaQuery(organizationId, { skip: !organizationId });
  const { data: postsData } = useGetContentDnaPostsQuery(organizationId, { skip: !organizationId });
  const [refresh, { isLoading: refreshing, error: refreshError }] = useRefreshContentDnaMutation();
  const [importHistory, { isLoading: importing, error: importError }] = useImportContentDnaMutation();

  if (authLoading || workspaceLoading || isLoading) {
    return <div className="flex min-h-screen items-center justify-center bg-gray-50"><Spinner /></div>;
  }

  const handleRefresh = async () => {
    setNotice('');
    const res = await refresh({ organizationId });
    if (res.data) {
      const s = res.data.sync;
      const reconnect = s && s.accountsNeedingReconnect && s.accountsNeedingReconnect.length;
      setNotice(`Read ${s ? s.synced : 0} post${s && s.synced === 1 ? '' : 's'} from Meta.${reconnect ? ' An account needs to be reconnected before its posts can be read.' : ''}${res.data.errors.length ? ' Part of the refresh failed; try again later.' : ''}`);
    }
  };

  const handleImport = async () => {
    setNotice('');
    const res = await importHistory({ organizationId });
    if (res.data) {
      const h = res.data.history;
      const reconnect = h && h.accounts.filter((a) => a.needsReconnect).length;
      const failed = h && h.accounts.filter((a) => a.ok === false && !a.needsReconnect).length;
      setNotice(`Imported ${h ? h.imported : 0} post${h && h.imported === 1 ? '' : 's'} from your connected accounts.${reconnect ? ' An account needs to be reconnected before its posts can be read.' : ''}${failed ? ` ${failed} account${failed === 1 ? '' : 's'} could not be read; try again later.` : ''}`);
    }
  };

  const analysis = data?.analysis;
  const history = data?.history;
  const recs = data?.recommendations || [];
  const posts = postsData?.posts || [];
  const dims = analysis ? Object.entries(analysis.dimensions).filter(([, list]) => list.length) : [];

  return (
    <AppLayout>
      <h1 className="font-display text-2xl font-bold text-ink-900">Content DNA</h1>
      <p className="mt-1 text-base text-gray-500">
        Create, publish, measure, learn, then generate better content. This reads how your own published posts performed and tells the content generators what has worked for your brand.
      </p>

      <div className="mt-6 rounded-2xl bg-white p-6 shadow-sm">
        <h2 className="text-lg font-semibold text-ink-900">Start from the posts you already have</h2>
        {data?.headline ? (
          <p className="mt-2 text-base text-ink-900">{data.headline}</p>
        ) : (
          <p className="mt-2 text-sm text-gray-600">
            {history?.canImport
              ? 'Import the last 90 days of your Instagram and Facebook posts, with their real results, and Content DNA can start learning today instead of after you have published here for weeks.'
              : 'Connect your Instagram or Facebook account (Connected Accounts) and your existing posts can be imported with their real results.'}
          </p>
        )}
        {history?.canImport && (
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <Button type="button" onClick={handleImport} isLoading={importing}>{history.importedPosts ? 'Import newer posts' : 'Import my past posts'}</Button>
            <span className="text-xs text-gray-400">
              {history.importedPosts} imported so far · {history.connectedAccounts.map((a) => `${a.platform}: ${a.name}`).join(', ')}
            </span>
          </div>
        )}
        <div className="mt-2"><FormError message={importError?.data?.message} /></div>
        {recs.length > 0 && (
          <ul className="mt-4 flex flex-col gap-1">
            {recs.map((r) => (
              <li key={`${r.dimension}-${r.value}`} className="text-sm text-gray-700">
                <span className={r.type === 'lean_into' ? 'font-medium text-green-700' : 'font-medium text-red-700'}>{r.text}</span>
                <span className="text-xs text-gray-400"> · {r.n} posts · {r.versusRest}x your other posts · {r.steering ? 'already steering new content' : 'not steering yet: needs to hold up'}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="mt-6 rounded-2xl bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-ink-900">What the generators are told</p>
            <p className="mt-1 text-sm text-gray-600">{data?.generatorSees?.summary || 'Nothing yet. A pattern has to show up in at least 3 posts, then be seen again in a later 30-day window, before it steers anything.'}</p>
          </div>
          <Button type="button" onClick={handleRefresh} isLoading={refreshing}>Read results and learn</Button>
        </div>
        <div className="mt-2"><FormError message={refreshError?.data?.message || error?.data?.message} /></div>
        <Notice message={notice} />
      </div>

      <div className="mt-6 rounded-2xl bg-white p-6 shadow-sm">
        <h2 className="text-lg font-semibold text-ink-900">Is it working?</h2>
        <p className="mt-1 text-sm text-gray-600">{data?.loop?.statement}</p>
        {data?.loop && (
          <p className="mt-2 text-xs text-gray-400">
            {data.loop.finalPosts} posts with final numbers · judged: {data.loop.verdicts.better} better, {data.loop.verdicts.similar} similar, {data.loop.verdicts.worse} worse
          </p>
        )}
      </div>

      <div className="mt-6 rounded-2xl bg-white p-6 shadow-sm">
        <h2 className="text-lg font-semibold text-ink-900">What has been learned</h2>
        {data?.learnings?.length ? (
          <div className="mt-3 flex flex-col gap-3">
            {data.learnings.map((l) => (
              <div key={l.id} className="rounded-xl border border-gray-100 p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_STYLE[l.status]}`}>{l.status}</span>
                  <span className="text-xs text-gray-400">{STATUS_TEXT[l.status]}</span>
                </div>
                <p className="mt-2 text-sm text-ink-900">{l.claim}</p>
                <p className="mt-1 text-xs text-gray-400">
                  {LABELS[l.dimension] || l.dimension}: {nice(l.value)} · followed in {l.appliedCount} post{l.appliedCount === 1 ? '' : 's'} ({l.betterCount} better, {l.worseCount} worse)
                </p>
              </div>
            ))}
          </div>
        ) : (
          <p className="mt-2 text-sm text-gray-500">{analysis && !analysis.sufficientData ? analysis.reason : 'Nothing has been learned yet.'}</p>
        )}
      </div>

      {data?.vision && data.vision.enabled && (
        <div className="mt-6 rounded-2xl bg-white p-6 shadow-sm">
          <h2 className="text-lg font-semibold text-ink-900">What your pictures actually show</h2>
          <p className="mt-1 text-sm text-gray-500">{data.vision.note}</p>
          <p className="mt-2 text-sm text-gray-700">
            {data.vision.read} picture{data.vision.read === 1 ? '' : 's'} looked at{data.vision.waiting > 0 ? `, ${data.vision.waiting} waiting (up to ${data.vision.perRun} are looked at per run)` : ''}
            {data.vision.unavailable > 0 ? `, ${data.vision.unavailable} could not be read` : ''}{data.vision.skipped > 0 ? `, ${data.vision.skipped} without a still picture` : ''}.
          </p>
          {data.vision.plannedVsActual?.checked > 0 && (
            <div className="mt-3">
              <p className="text-sm font-semibold text-ink-900">Planned versus actual</p>
              <p className="text-sm text-gray-600">In {data.vision.plannedVsActual.differ} of {data.vision.plannedVsActual.checked} pictures with a planned look, the picture did not match what the brief asked for.</p>
              <ul className="mt-1 list-disc pl-5 text-xs text-amber-700">
                {(data.vision.plannedVsActual.examples || []).map((e) => <li key={e.postPerformanceId}>{e.text}</li>)}
              </ul>
            </div>
          )}
        </div>
      )}

      {analysis?.sufficientData && (
        <div className="mt-6 rounded-2xl bg-white p-6 shadow-sm">
          <h2 className="text-lg font-semibold text-ink-900">Everything measured</h2>
          <p className="mt-1 text-sm text-gray-500">
            {analysis.postsCompared} posts compared, {analysis.basisLabel ? `engagement rate ${analysis.basisLabel}` : 'engagement rate'}. 1.0x is a typical post for its platform.
          </p>
          {data?.rateBases?.inUse?.length > 0 && (
            <ul className="mt-2 list-disc pl-5 text-xs text-gray-500">
              {data.rateBases.inUse.map((b) => <li key={b.platform}>{b.platform}: {b.label} — {b.meaning}</li>)}
            </ul>
          )}
          {analysis.leftOut?.length > 0 && (
            <p className="mt-2 text-xs text-amber-700">
              Not compared, because they were measured a different way: {analysis.leftOut.map((x) => `${x.posts} ${x.platform} post${x.posts === 1 ? '' : 's'} (${x.basis})`).join(', ')}. {data?.rateBases?.note}
            </p>
          )}
          <div className="mt-4 flex flex-col gap-5">
            {dims.map(([dim, list]) => (
              <div key={dim}>
                <p className="text-sm font-semibold text-ink-900">{LABELS[dim] || dim}{SEEN.includes(dim) && <span className="ml-2 rounded bg-indigo-50 px-1.5 py-0.5 text-xs font-normal text-indigo-700">seen in the picture</span>}</p>
                <div className="mt-1 divide-y divide-gray-100">
                  {list.map((g) => (
                    <div key={g.value} className="flex items-center justify-between gap-3 py-1.5 text-sm">
                      <span className="text-gray-700">{nice(g.value)} <span className="text-xs text-gray-400">({g.n} post{g.n === 1 ? '' : 's'})</span></span>
                      <span className="flex items-center gap-3">
                        <span className="text-gray-500">{g.index}x</span>
                        <span className={`w-28 text-right text-xs ${VERDICT_STYLE[g.verdict]}`}>{VERDICT[g.verdict]}</span>
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="mt-6 rounded-2xl bg-white p-6 shadow-sm">
        <h2 className="text-lg font-semibold text-ink-900">Measured posts</h2>
        {posts.length === 0 && <p className="mt-2 text-sm text-gray-400">No published posts have been measured yet. Posts you publish here are read about 2 hours after they go out, and past posts can be imported above.</p>}
        <div className="mt-3 flex flex-col gap-2">
          {posts.map((p) => (
            <div key={p.id} className="rounded-xl border border-gray-100 p-3">
              <p className="text-sm text-ink-900">{p.caption || '(no caption)'}</p>
              <p className="mt-1 text-xs text-gray-500">
                {p.platform}{p.source === 'imported' ? ' (imported)' : ''} · {p.publishedAt ? new Date(p.publishedAt).toLocaleDateString() : ''} · {p.rateLabel}: {pct(p.engagementRate)}{p.rateDenominator ? ` of ${p.rateDenominator.toLocaleString()}` : ''}
                {p.followedLearnings ? ' · followed the learnings' : ''}{p.verdict ? ` · ${p.verdict.toLowerCase()}` : ''}
              </p>
              <div className="mt-2 grid gap-2 text-xs sm:grid-cols-3">
                <div><p className="font-semibold text-gray-600">Planned</p><p className="text-gray-400">{Object.entries(p.planned || {}).map(([k, v]) => `${LABELS[k] || k}: ${nice(v)}`).join(' · ') || '—'}</p></div>
                <div>
                  <p className="font-semibold text-gray-600">Actual (what the picture shows)</p>
                  {p.actual
                    ? <p className="text-gray-400">{Object.entries(p.actual.tags || {}).map(([k, v]) => `${LABELS[k] || k}: ${nice(v)}`).join(' · ')}{p.actual.details?.product_type ? ` · Product: ${p.actual.details.product_type}` : ''}{p.actual.details?.environment_detail ? ` · Place: ${p.actual.details.environment_detail}` : ''}</p>
                    : <p className="text-gray-400">{p.visualStatus === 'unavailable' ? 'Could not be read' : p.visualStatus === 'skipped' ? 'No still picture' : 'Not looked at yet'}</p>}
                  {p.actual?.differences?.length > 0 && <ul className="mt-1 list-disc pl-4 text-amber-700">{p.actual.differences.map((d) => <li key={d.code}>{d.text}</li>)}</ul>}
                </div>
                <div><p className="font-semibold text-gray-600">Performance</p><p className="text-gray-400">{p.rateLabel}: {pct(p.engagementRate)}{p.saves !== null && p.saves !== undefined ? ` · ${p.saves} saves` : ''}</p></div>
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="mt-6 rounded-2xl bg-gray-50 p-6">
        <h2 className="text-sm font-semibold text-ink-900">Good to know</h2>
        <ul className="mt-2 list-disc pl-5 text-sm text-gray-600">
          {(data?.limits || []).map((t) => <li key={t}>{t}</li>)}
        </ul>
      </div>
    </AppLayout>
  );
}
