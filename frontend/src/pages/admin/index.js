import Link from 'next/link';
import PageHeader from '../../components/common/PageHeader';
import AdminShell from '../../components/admin/AdminShell';
import MoneyTrend from '../../components/admin/MoneyTrend';
import { Skeleton, ErrorState } from '../../components/common/states';
import { useAdminDashboardQuery } from '../../store/api/adminApi';
import { LEVEL_WORDS, monthText, modesText } from '../../utils/adminDashboard';
import { amount, count } from '../../utils/adminCosts';
import { dateText } from '../../utils/adminPricing';

const CARD = 'rounded-2xl border border-gray-200 bg-white p-5';
const LEVEL = { problem: 'bg-danger-50 text-danger-700', todo: 'bg-primary-50 text-primary-700', info: 'bg-gray-100 text-gray-600' };
const Stat = ({ id, label, value, note }) => (
  <div data-stat={id} className="rounded-2xl border border-gray-200 bg-white p-4">
    <p className="text-xs font-medium text-gray-500">{label}</p>
    <p className="mt-1 break-words text-xl font-semibold text-ink-900">{value}</p>
    {note && <p className="mt-1 text-xs text-gray-500">{note}</p>}
  </div>
);
const Stats = ({ children }) => <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{children}</div>;

const Attention = ({ list }) => (
  <section className={CARD}>
    <h2 className="font-display text-base font-semibold text-ink-900">Needs attention</h2>
    {!list.length ? <p data-all-clear className="mt-1 text-sm text-gray-600">Nothing right now.</p> : (
      <ul id="attention" className="mt-2 divide-y divide-gray-100">
        {list.map((a) => (
          <li key={a.text}><Link href={a.href} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-2.5 text-sm hover:underline"><span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${LEVEL[a.level]}`}>{LEVEL_WORDS[a.level]}</span><span className="min-w-0 flex-1 text-ink-900">{a.text}</span></Link></li>
        ))}
      </ul>
    )}
  </section>
);

const Money = ({ money }) => {
  const m = money.current;
  return (
    <>
      <Stats>
        <Stat id="earned" label="Earned this month" value={amount(m.earned)} note="Before GST; longer plans spread over their months" />
        <Stat id="cost" label={m.unknownCalls ? 'AI cost known so far (estimate)' : 'AI cost (estimate)'} value={amount(m.cost)} note={m.unknownCalls ? `${count(m.unknownCalls)} call(s) have no cost yet` : 'From usage, not from provider invoices'} />
        <Stat id="left" label={m.unknownCalls ? 'Left after estimated AI cost (at most)' : 'Left after estimated AI cost'} value={amount(m.left)} note="Not counting servers, fees or staff" />
        <Stat id="received" label="Money received" value={amount(m.received)} note="Less refunds" />
      </Stats>
      <MoneyTrend months={money.trend} />
    </>
  );
};

const Customers = ({ c }) => (
  <>
    <Stats>
      <Stat id="paying" label="Paying businesses" value={count(c.paying)} note={c.payingByPlan.map((p) => `${p.plan} ${count(p.businesses)}`).join(' · ') || null} />
      <Stat id="businesses" label="All businesses" value={count(c.businesses)} note={`${count(c.newBusinesses)} new this month`} />
      <Stat id="free" label="On free access" value={count(c.freeAccess)} />
      <Stat id="suspended" label="Suspended businesses" value={count(c.suspended)} note={`${count(c.people)} people have accounts`} />
    </Stats>
    {c.endingSoon.length > 0 && (
      <section className={CARD}>
        <h2 className="font-display text-base font-semibold text-ink-900">Ending in the next 14 days</h2>
        <ul id="ending-soon" className="mt-2 divide-y divide-gray-100 text-sm">{c.endingSoon.map((e) => <li key={`${e.kind}-${e.organizationId}`} className="flex flex-wrap justify-between gap-x-4 gap-y-0.5 py-2"><span className="min-w-0 break-words text-ink-900">{e.name} <span className="text-gray-400">#{e.organizationId}</span></span><span className="text-gray-500">{e.plan}{e.kind === 'free' ? ', free' : ''} · {dateText(e.until)}</span></li>)}</ul>
      </section>
    )}
  </>
);

const Credits = ({ c }) => (
  <section id="credits-summary" className={CARD}>
    <h2 className="font-display text-base font-semibold text-ink-900">Credits this month</h2>
    <p className="mt-1 text-sm text-gray-600">{count(c.used)} used, {count(c.given)} given. Businesses: {modesText(c.modes)}.</p>
    {c.top.length > 0 && <ul className="mt-2 divide-y divide-gray-100 text-sm">{c.top.map((a) => <li key={a.action} className="flex justify-between gap-4 py-2"><span className="min-w-0 break-words text-ink-900">{a.action}</span><span className="shrink-0 text-gray-500">{count(a.times)} times · {count(a.credits)} credits</span></li>)}</ul>}
  </section>
);

function Overview() {
  const { data, error, refetch } = useAdminDashboardQuery();
  if (error) return <ErrorState error={error} onRetry={refetch} />;
  if (!data) return <Skeleton lines={8} />;
  return (
    <div id="overview" className="flex flex-col gap-4">
      <Attention list={data.attention} />
      {data.money && <Money money={data.money} />}
      {data.customers && <Customers c={data.customers} />}
      {data.credits && <Credits c={data.credits} />}
      <p className="text-xs text-gray-500">{monthText(data.month, 'long')} (UTC), as of {dateText(data.at)}.</p>
    </div>
  );
}

export default function AdminOverviewPage() {
  return (
    <AdminShell section="overview">
      {() => (
        <>
          <PageHeader title="Overview" description="Where the business stands, and what needs someone to act." />
          <Overview />
        </>
      )}
    </AdminShell>
  );
}
