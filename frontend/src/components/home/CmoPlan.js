import Link from 'next/link';
import { RefreshCw } from 'lucide-react';
import { useGetCmoPlanQuery, useRefreshCmoPlanMutation } from '../../store/api/cmoApi';
import { planView } from '../../utils/home';
import FormError from '../common/FormError';
import Section from './Section';
import CreditCost from '../common/CreditCost';

const AREA_LABELS = { strategy: 'Strategy', creative: 'Creative', media: 'Media', experiments: 'Experiments' };
const PRIORITY_STYLES = { high: 'text-danger-600', medium: 'text-amber-700', low: 'text-gray-500' };
const dayText = (d) => new Date(d).toLocaleDateString();
const errText = (e) => e?.data?.error?.message || e?.data?.message || e?.message || 'Something went wrong.';

function PlanItem({ item }) {
  const hold = item.kind === 'hold';
  return (
    <div data-plan-item={item.kind} className={`border-t border-gray-100 py-3 ${hold ? 'text-gray-600' : ''}`}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[11px] font-medium uppercase tracking-wide text-gray-400">{AREA_LABELS[item.area] || item.area}</span>
        {hold ? (
          <span className="text-[11px] font-medium text-blue-700">Leave alone{item.blockedUntil ? ` until ${dayText(item.blockedUntil)}` : ''}</span>
        ) : (
          <span className={`text-[11px] font-medium ${PRIORITY_STYLES[item.priority] || PRIORITY_STYLES.low}`}>{item.priority} priority</span>
        )}
      </div>
      <h3 className="mt-1 text-sm font-semibold text-ink-900">{item.title}</h3>
      <ul className="mt-1 list-disc pl-5 text-xs text-gray-600">
        {(item.why || []).map((w, i) => (<li key={i}>{w}</li>))}
      </ul>
      {item.action && <Link href={item.action.href} className="mt-2 inline-block text-xs font-medium text-primary-600 hover:text-primary-700">{item.action.label} →</Link>}
    </div>
  );
}

// The whole AI CMO plan, on Home (it used to be its own page): the briefing and where it came from, what is ready, what needs a decision and why, what is being left
// alone on purpose, and the button to check again. The CMO only recommends - nothing here changes anything.
export default function CmoPlan({ organizationId }) {
  const plan = useGetCmoPlanQuery(organizationId, { skip: !organizationId });
  const [refresh, { isLoading: refreshing, error }] = useRefreshCmoPlanMutation();
  const view = planView(plan.currentData?.plan);
  const action = (
    <button type="button" onClick={() => refresh(organizationId)} disabled={refreshing || !organizationId} data-refresh-plan
      className="inline-flex shrink-0 items-center gap-1.5 text-xs font-medium text-primary-600 transition hover:underline disabled:opacity-50">
      <RefreshCw size={13} className={refreshing ? 'animate-spin' : ''} aria-hidden="true" />{refreshing ? 'Checking…' : 'Refresh plan'}
    </button>
  );
  const withCost = <span className="flex items-center gap-2"><CreditCost action="cmo_refresh" />{action}</span>;
  return (
    <Section id="plan" title="AI CMO plan" action={withCost} state={plan} lines={4}>
      <p className="mb-3 text-xs text-gray-500">What matters next across strategy, creative, media and experiments - and what is deliberately being left alone. The CMO recommends; it never changes anything itself. Actions still go through your approval levels, and the optimizer's observation window and running experiments are respected.</p>
      <FormError message={error ? errText(error) : null} />
      {!view ? <p className="text-sm text-gray-500">No plan yet. Use Refresh plan to check your marketing and get one.</p> : (
        <>
          <div className="border-l-2 border-gray-200 pl-4">
            <p data-plan-briefing className="text-sm text-ink-900">{view.briefing}</p>
            <p className="mt-2 text-xs text-gray-400">
              {view.source}{view.checkedAt ? ` · checked ${dayText(view.checkedAt)}` : ''}
            </p>
          </div>

          {view.readiness.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1">
              {view.readiness.map((r) => (
                <span key={r.key} title={r.detail} className={`text-xs ${r.ready ? 'text-emerald-700' : 'text-gray-500'}`}>{r.ready ? '✓' : '○'} {r.label}: {r.detail}</span>
              ))}
            </div>
          )}

          <h3 className="mb-2 mt-5 text-sm font-semibold text-ink-900">What to do next</h3>
          {view.doing.length === 0 ? <p className="text-sm text-gray-500">Nothing needs a decision right now.</p> : <div className="flex flex-col">{view.doing.map((i) => <PlanItem key={i.key} item={i} />)}</div>}

          {view.holding.length > 0 && (
            <>
              <h3 className="mb-1 mt-6 text-sm font-semibold text-ink-900">Deliberately left alone</h3>
              <p className="mb-2 text-xs text-gray-500">Changing these now would disturb the data they need. Not doing anything is the decision.</p>
              <div className="flex flex-col">{view.holding.map((i) => <PlanItem key={i.key} item={i} />)}</div>
            </>
          )}
        </>
      )}
    </Section>
  );
}
