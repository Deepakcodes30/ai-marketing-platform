import { useState } from 'react';
import PageHeader from '../../components/common/PageHeader';
import AdminShell from '../../components/admin/AdminShell';
import PlanEditor from '../../components/admin/PlanEditor';
import Modal from '../../components/common/Modal';
import TextField from '../../components/common/TextField';
import Button from '../../components/common/Button';
import FormError from '../../components/common/FormError';
import Notice from '../../components/common/Notice';
import { Skeleton, ErrorState } from '../../components/common/states';
import { useAdminPlansQuery, useAdminPlanHistoryQuery, useAdminCancelPlanChangeMutation } from '../../store/api/adminApi';
import { rupees, termsText, dateText, STATE_WORDS, SOURCE_WORDS } from '../../utils/adminPricing';

const message = (error) => (error && error.data && error.data.message) || (error ? 'That did not work. Try again.' : '');
const LINK = 'text-sm font-medium text-primary-600 hover:underline';
const Badge = ({ children }) => <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-600">{children}</span>;

function PlanCard({ plan, featureCount, limitLabels, canPublish, onEdit, onHistory, onCancel }) {
  const v = plan.current;
  const limits = Object.entries(limitLabels).map(([key, label]) => `${label}: ${v.limits[key] ?? 'unlimited'}`);
  return (
    <article data-plan={plan.slug} className="flex flex-col rounded-2xl border border-gray-200 bg-white p-5">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="font-display text-lg font-semibold text-ink-900">{plan.name}</h2>
        {plan.isTrial && <Badge>Trial</Badge>}
        {plan.isDefault && <Badge>Given to new businesses</Badge>}
        {!v.onSale && <Badge>Off sale</Badge>}
        {v.onSale && !plan.isTrial && v.pricePaise === null && <Badge>Not sold: no price</Badge>}
      </div>
      <p className="mt-1 text-xl font-semibold text-ink-900" data-price>{plan.isTrial ? 'Free' : rupees(v.pricePaise)}{!plan.isTrial && v.pricePaise !== null && <span className="text-xs font-normal text-gray-500"> per month + GST</span>}</p>
      <dl className="mt-3 flex flex-col gap-1 text-sm text-gray-600">
        <div data-credits>{v.monthlyCredits.toLocaleString('en-IN')} credits{plan.billingPeriod === 'one_time' ? ' once' : ' every month'}{v.trialDays ? `, for ${v.trialDays} days` : ''}</div>
        {!plan.isTrial && <div>{termsText(v.terms)}</div>}
        <div>{limits.join(' · ')}</div>
        <div data-features>{v.features.length} of {featureCount} features</div>
        <div>{plan.paidBusinesses} {plan.paidBusinesses === 1 ? 'business is' : 'businesses are'} in a paid term</div>
      </dl>
      {v.features.length === 0 && <p data-no-features className="mt-3 rounded-lg border border-danger-500 bg-danger-50 px-3 py-2 text-sm text-danger-700">This plan includes no features. A business on it cannot use anything that a plan unlocks.</p>}
      {plan.scheduled && (
        <div data-scheduled className="mt-3 rounded-xl border border-primary-100 bg-primary-50 p-3 text-sm text-primary-700">
          <p className="font-medium">Changes on {dateText(plan.scheduled.effectiveAt)}</p>
          {plan.scheduled.changes.map((c) => <p key={c.field}>{c.label}: {c.from || '—'} → {c.to || '—'}</p>)}
          <p className="mt-1 text-xs">{plan.scheduled.by}{plan.scheduled.reason ? ` · ${plan.scheduled.reason}` : ''}</p>
          {canPublish && <button type="button" data-cancel-change onClick={() => onCancel(plan)} className={`mt-1 ${LINK}`}>Cancel this change</button>}
        </div>
      )}
      <div className="mt-auto flex flex-wrap gap-4 pt-4">
        {canPublish && <button type="button" data-edit onClick={() => onEdit(plan)} disabled={!!plan.scheduled} title={plan.scheduled ? 'Cancel the scheduled change first' : undefined} className={`${LINK} disabled:cursor-not-allowed disabled:opacity-50`}>Edit</button>}
        <button type="button" data-history onClick={() => onHistory(plan)} className={LINK}>History</button>
      </div>
    </article>
  );
}

function CancelChange({ plan, onClose, onDone }) {
  const [cancel, { isLoading, error }] = useAdminCancelPlanChangeMutation();
  const [reason, setReason] = useState('');
  const [password, setPassword] = useState('');
  const submit = async (e) => {
    e.preventDefault();
    try { await cancel({ id: plan.scheduled.versionId, reason, password }).unwrap(); onDone(`The scheduled change to ${plan.name} was cancelled.`); } catch { /* shown below */ }
  };
  return (
    <Modal isOpen onClose={onClose} title="Cancel scheduled change">
      <form id="plan-cancel" onSubmit={submit} className="flex flex-col gap-4">
        <p className="text-sm text-gray-600">{plan.name} stays as it is now. The change planned for {dateText(plan.scheduled.effectiveAt)} will not happen.</p>
        <FormError message={message(error)} />
        <TextField id="reason" label="Reason" hint="Kept in the audit log." value={reason} onChange={(e) => setReason(e.target.value)} minLength={3} maxLength={500} required />
        <TextField id="confirm-password" name="password" type="password" label="Your password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        <Button type="submit" isLoading={isLoading}>Cancel the change</Button>
      </form>
    </Modal>
  );
}

function History({ plan, onClose }) {
  const { data, error, refetch } = useAdminPlanHistoryQuery(plan.id);
  return (
    <Modal isOpen onClose={onClose} title={`History of ${plan.name}`} size="xl">
      {error ? <ErrorState error={error} onRetry={refetch} /> : !data ? <Skeleton lines={4} /> : (
        <ul id="plan-history" className="divide-y divide-gray-100">
          {data.versions.map((v) => (
            <li key={v.id} className="py-3 text-sm">
              <p className="font-medium text-ink-900">{STATE_WORDS[v.state]} · {v.source === 'backfill' ? 'from the start' : dateText(v.effectiveAt)}</p>
              <p className="text-gray-600">{rupees(v.values.pricePaise)} · {v.values.monthlyCredits.toLocaleString('en-IN')} credits · {v.values.features.length} features{v.values.onSale ? '' : ' · off sale'}</p>
              <p className="text-xs text-gray-500">{SOURCE_WORDS[v.source] || v.source}{v.by ? ` by ${v.by}` : ''}{v.reason ? `: ${v.reason}` : ''}{v.cancelledBy ? ` · cancelled by ${v.cancelledBy}: ${v.cancelReason}` : ''}</p>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}

function Pricing({ admin }) {
  const { data, error, refetch } = useAdminPlansQuery();
  const [open, setOpen] = useState(null); // { type: 'edit' | 'history' | 'cancel', plan }
  const [notice, setNotice] = useState('');
  const canPublish = admin.permissions.includes('pricing.publish');
  const show = (type) => (plan) => { setNotice(''); setOpen({ type, plan }); };
  const done = (text) => { setOpen(null); setNotice(text); };
  const close = () => setOpen(null);
  if (error) return <ErrorState error={error} onRetry={refetch} />;

  return (
    <>
      <PageHeader title="Subscription & Pricing" description="What each plan costs and includes. A change applies to new purchases; a paid term keeps the credits, limits and features it was bought with until it ends." />
      <div className="mb-4"><Notice message={notice} /></div>
      {data && !data.protection && <p id="protection-off" className="mb-4 rounded-lg border border-danger-500 bg-danger-50 px-3.5 py-2.5 text-sm text-danger-700">Paid-term protection is switched off on the server (PRICING_TERM_PROTECTION). Changes to credits, limits or features cannot be published while businesses are in a paid term.</p>}
      {!data ? <Skeleton lines={6} /> : (
        <>
          <div id="admin-plans" className="grid gap-4 md:grid-cols-2">
            {data.plans.map((p) => <PlanCard key={p.id} plan={p} featureCount={data.features.length} limitLabels={data.limitLabels} canPublish={canPublish} onEdit={show('edit')} onHistory={show('history')} onCancel={show('cancel')} />)}
          </div>
          <p className="mt-4 text-xs text-gray-500">Limits apply to businesses whose billing mode is enforce. Credit packs and what each action costs are set as before until Credit Management is built.</p>
          {open && open.type === 'edit' && <PlanEditor plan={open.plan} features={data.features} limitLabels={data.limitLabels} onClose={close} onDone={done} />}
          {open && open.type === 'history' && <History plan={open.plan} onClose={close} />}
          {open && open.type === 'cancel' && <CancelChange plan={open.plan} onClose={close} onDone={done} />}
        </>
      )}
    </>
  );
}

export default function AdminPricingPage() {
  return <AdminShell section="pricing">{(admin) => <Pricing admin={admin} />}</AdminShell>;
}
