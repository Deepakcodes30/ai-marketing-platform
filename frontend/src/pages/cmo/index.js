import Link from 'next/link';
import { useSelector } from 'react-redux';
import { useGetCmoPlanQuery, useRefreshCmoPlanMutation } from '../../store/api/cmoApi';
import AppLayout from '../../components/layout/AppLayout';
import Notice from '../../components/common/Notice';
import FormError from '../../components/common/FormError';
import Spinner from '../../components/common/Spinner';
import { useAuthGuard } from '../../hooks/useAuthGuard';
import { useWorkspaceGuard } from '../../hooks/useWorkspaceGuard';

const AREA_LABELS = { strategy: 'Strategy', creative: 'Creative', media: 'Media', experiments: 'Experiments' };
const PRIORITY_STYLES = { high: 'bg-danger-50 text-danger-600', medium: 'bg-amber-50 text-amber-700', low: 'bg-gray-100 text-gray-500' };
const dayText = (d) => new Date(d).toLocaleDateString();
const errText = (e) => e?.data?.error?.message || e?.data?.message || e?.message || 'Something went wrong.';

function PlanItem({ item }) {
  const hold = item.kind === 'hold';
  return (
    <div className={`rounded-xl p-4 shadow-sm ${hold ? 'border border-dashed border-gray-300 bg-gray-50' : 'bg-white'}`}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[11px] font-medium uppercase tracking-wide text-gray-400">{AREA_LABELS[item.area]}</span>
        {hold ? (
          <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-medium text-blue-700">Leave alone{item.blockedUntil ? ` until ${dayText(item.blockedUntil)}` : ''}</span>
        ) : (
          <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${PRIORITY_STYLES[item.priority]}`}>{item.priority} priority</span>
        )}
      </div>
      <h3 className="mt-1 text-sm font-semibold text-ink-900">{item.title}</h3>
      <ul className="mt-1 list-disc pl-5 text-xs text-gray-600">
        {item.why.map((w, i) => (<li key={i}>{w}</li>))}
      </ul>
      {item.action && <Link href={item.action.href} className="mt-2 inline-block text-xs font-medium text-primary-600 hover:text-primary-700">{item.action.label} →</Link>}
    </div>
  );
}

export default function CmoPage() {
  const { isLoading: authLoading } = useAuthGuard();
  const { isLoading: workspaceLoading } = useWorkspaceGuard();
  const organizationId = useSelector((state) => state.workspace.activeOrganizationId);
  const { data, isLoading } = useGetCmoPlanQuery(organizationId, { skip: !organizationId });
  const [refresh, { isLoading: refreshing, error }] = useRefreshCmoPlanMutation();

  if (authLoading || workspaceLoading || isLoading) {
    return <div className="flex min-h-screen items-center justify-center bg-gray-50"><Spinner /></div>;
  }
  const plan = data?.plan;
  const doing = (plan?.items || []).filter((i) => i.kind === 'do');
  const holding = (plan?.items || []).filter((i) => i.kind === 'hold');

  return (
    <AppLayout>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-ink-900">AI CMO</h1>
          <p className="mt-1 text-base text-gray-500">What matters next across strategy, creative, media and experiments - and what is deliberately being left alone.</p>
        </div>
        <button type="button" disabled={refreshing} onClick={() => refresh(organizationId)} className="shrink-0 rounded-lg bg-primary-600 px-4 py-2 text-sm font-medium text-white hover:bg-primary-700 disabled:opacity-50">{refreshing ? 'Checking…' : 'Refresh plan'}</button>
      </div>
      <Notice message="The CMO recommends; it never changes anything itself. Actions still go through your approval levels, and the optimizer's observation window and running experiments are respected." />
      <FormError message={error ? errText(error) : null} />

      {plan && (
        <>
          <div className="mt-5 rounded-2xl bg-white p-5 shadow-sm">
            <p className="text-base text-ink-900">{plan.briefing}</p>
            <p className="mt-2 text-xs text-gray-400">
              {plan.briefingSource === 'ai' ? 'Briefing written by AI from the plan below' : 'Briefing written by the platform'} · checked {dayText(plan.checkedAt)}
              {plan.businessBrainVersion ? ` · Business Brain v${plan.businessBrainVersion}` : ''}
            </p>
          </div>

          <div className="mt-4 flex flex-wrap gap-2">
            {plan.readiness.map((r) => (
              <span key={r.key} title={r.detail} className={`rounded-full px-3 py-1 text-xs ${r.ready ? 'bg-emerald-50 text-emerald-700' : 'bg-gray-100 text-gray-500'}`}>{r.ready ? '✓' : '○'} {r.label}: {r.detail}</span>
            ))}
          </div>

          <h2 className="mb-2 mt-6 font-display text-lg font-semibold text-ink-900">What needs you</h2>
          {doing.length === 0 ? <p className="text-sm text-gray-500">Nothing needs a decision right now.</p> : <div className="flex flex-col gap-3">{doing.map((i) => <PlanItem key={i.key} item={i} />)}</div>}

          {holding.length > 0 && (
            <>
              <h2 className="mb-1 mt-8 font-display text-lg font-semibold text-ink-900">Deliberately left alone</h2>
              <p className="mb-2 text-xs text-gray-500">Changing these now would disturb the data they need. Not doing anything is the decision.</p>
              <div className="flex flex-col gap-3">{holding.map((i) => <PlanItem key={i.key} item={i} />)}</div>
            </>
          )}
        </>
      )}
    </AppLayout>
  );
}
