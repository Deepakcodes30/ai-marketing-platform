import { useState } from 'react';
import PageHeader from '../../components/common/PageHeader';
import AdminShell from '../../components/admin/AdminShell';
import CostDialog from '../../components/admin/CostParts';
import Button from '../../components/common/Button';
import Notice from '../../components/common/Notice';
import { Skeleton, ErrorState } from '../../components/common/states';
import { useAdminChecksQuery, useAdminConfirmPricesMutation } from '../../store/api/adminApi';
import { SETUP_WORDS, JOB_WORDS, modesText, confirmBody } from '../../utils/adminDashboard';
import { rupees, dateText } from '../../utils/adminPricing';

const CARD = 'rounded-2xl border border-gray-200 bg-white p-5';
const TONE = { ok: 'bg-gray-100 text-gray-600', warn: 'bg-primary-50 text-primary-700', fail: 'bg-danger-50 text-danger-700' };
const Tag = ({ tone, children }) => <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${TONE[tone]}`}>{children}</span>;
const Line = ({ tone, tag, children }) => <li className="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-2 text-sm"><Tag tone={tone}>{tag}</Tag><span className="min-w-0 flex-1 break-words text-gray-700">{children}</span></li>;
const Card = ({ id, title, summary, children }) => (
  <section id={id} className={CARD}>
    <h2 className="font-display text-base font-semibold text-ink-900">{title}</h2>
    <p data-summary className="mt-0.5 text-sm text-gray-600">{summary}</p>
    {children}
  </section>
);

function ConfirmPrices({ unconfirmed, onClose, onDone }) {
  const [confirm, state] = useAdminConfirmPricesMutation();
  return (
    <CostDialog id="confirm-prices" title="Confirm these prices" submit="They are right" state={state} onClose={onClose} onDone={onDone} done={() => 'The prices are confirmed. None of them changed.'} send={(body) => confirm({ ...confirmBody(unconfirmed), ...body })}>
      <p className="text-sm text-gray-600">This says that someone has looked at the prices the system started with and wants to keep them. To change one instead, close this and use Subscription &amp; Pricing or Credit Management.</p>
      <ul data-prices className="max-h-64 divide-y divide-gray-100 overflow-y-auto rounded-xl border border-gray-200 px-4 text-sm">
        {unconfirmed.plans.map((p) => <li key={p.slug} className="flex justify-between gap-4 py-1.5"><span>{p.name} plan</span><span className="text-gray-600">{rupees(p.pricePaise)} a month</span></li>)}
        {unconfirmed.actions.map((a) => <li key={a.key} className="flex justify-between gap-4 py-1.5"><span>{a.label}</span><span className="shrink-0 text-gray-600">{a.credits} credits</span></li>)}
      </ul>
    </CostDialog>
  );
}

function Checks({ admin }) {
  const { data, error, refetch, isFetching } = useAdminChecksQuery();
  const [open, setOpen] = useState(false);
  const [notice, setNotice] = useState('');
  if (error) return <ErrorState error={error} onRetry={refetch} />;
  if (!data) return <Skeleton lines={8} />;
  const waiting = data.unconfirmed.actions.length + data.unconfirmed.plans.length;
  const jobsBad = data.jobs.filter((j) => j.state !== 'ok').length;
  return (
    <div id="checks" className="flex flex-col gap-4">
      <Notice message={notice} />
      <div className="flex flex-wrap items-center justify-between gap-3"><p className="text-sm text-gray-600">Checked {dateText(data.checkedAt)}. Checking changes nothing.</p><Button type="button" id="check-again" onClick={refetch} isLoading={isFetching}>Check again</Button></div>
      <Card id="check-records" title="Money and credit records" summary={data.records.ok ? (data.records.warnings ? `Everything adds up. ${data.records.warnings} thing(s) to look at.` : 'Everything adds up: payments, invoices, credits and paid terms.') : `${data.records.errors} problem(s) found.`}>
        {data.records.findings.length > 0 && <ul className="mt-2 divide-y divide-gray-100">{data.records.findings.map((f, i) => <Line key={i} tone={f.severity === 'error' ? 'fail' : 'warn'} tag={f.severity === 'error' ? 'Problem' : 'Look at this'}>{f.organizationId ? `Business #${f.organizationId}: ` : ''}{f.text}</Line>)}</ul>}
      </Card>
      <Card id="check-prices" title="Prices" summary={data.priceDifferences ? `${data.priceDifferences} price(s) were changed outside this panel. They are added to the history within five minutes.` : 'What customers are charged matches the recorded price history.'}>
        {waiting > 0 && <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-sm text-gray-700"><span>{waiting} price(s) are still what the system started with and have not been confirmed.</span>{admin.permissions.includes('pricing.publish') && <Button type="button" id="open-confirm" onClick={() => { setNotice(''); setOpen(true); }}>Review and confirm</Button>}</div>}
        {data.retired.length > 0 && <ul className="mt-2 divide-y divide-gray-100">{data.retired.map((r) => <Line key={r} tone="warn" tag="Not used any more">{r}</Line>)}</ul>}
      </Card>
      <Card id="check-setup" title="Ready to take payments?" summary={`${data.setup.ok ? 'Nothing blocks it.' : `${data.setup.failures} thing(s) must be fixed first.`} Businesses now: ${modesText(data.modes)}. Charging is switched on from the server, never from this page.`}>
        <ul className="mt-2 divide-y divide-gray-100">{[...data.setup.items].sort((a, b) => ['fail', 'warn', 'ok'].indexOf(a.level) - ['fail', 'warn', 'ok'].indexOf(b.level)).map((i) => <Line key={i.id} tone={i.level} tag={SETUP_WORDS[i.level]}>{i.text}</Line>)}</ul>
      </Card>
      <Card id="check-jobs" title="Background jobs" summary={!data.jobs.length ? 'No background job has run yet.' : jobsBad ? `${jobsBad} of ${data.jobs.length} need attention. The server’s log has the details.` : `All ${data.jobs.length} are running.`}>
        {jobsBad > 0 && <ul className="mt-2 divide-y divide-gray-100">{data.jobs.filter((j) => j.state !== 'ok').map((j) => <Line key={j.name} tone="fail" tag={JOB_WORDS[j.state]}>{j.name}{j.lastRun ? `, last run ${dateText(j.lastRun)}` : ''}</Line>)}</ul>}
      </Card>
      {open && <ConfirmPrices unconfirmed={data.unconfirmed} onClose={() => setOpen(false)} onDone={(text) => { setOpen(false); setNotice(text); }} />}
    </div>
  );
}

export default function AdminChecksPage() {
  return (
    <AdminShell section="checks">
      {(admin) => (
        <>
          <PageHeader title="Checks" description="Whether the records add up, the prices are confirmed, and the system is ready to take payments." />
          <Checks admin={admin} />
        </>
      )}
    </AdminShell>
  );
}
