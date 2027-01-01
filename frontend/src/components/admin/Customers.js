import { useState } from 'react';
import Notice from '../common/Notice';
import { Skeleton, ErrorState } from '../common/states';
import SearchList from './SearchList';
import { PersonStatus, BusinessStatus, FreeAccess, EndFreeAccess } from './CustomerActions';
import { useAdminCustomersQuery, useAdminCustomerQuery } from '../../store/api/adminApi';
import { ROLE_WORDS, HISTORY_WORDS, PEOPLE_HIDDEN, standingText, peopleText } from '../../utils/adminCustomers';
import { MODE_WORDS } from '../../utils/adminCredits';
import { dateText } from '../../utils/adminPricing';

const CARD = 'rounded-2xl border border-gray-200 bg-white p-5';
const LINK = 'text-sm font-medium text-primary-600 hover:underline';
const STATUS = { key: 'status', label: 'Show', all: 'Everyone', options: { active: 'Active', suspended: 'Suspended' } };
const Suspended = () => <span data-suspended className="ml-2 rounded-full bg-danger-50 px-2 py-0.5 text-xs font-medium text-danger-700">Suspended</span>;
const Fact = ({ label, children }) => <div className="flex flex-wrap justify-between gap-x-4 gap-y-0.5 py-1.5"><dt className="text-gray-500">{label}</dt><dd className="min-w-0 break-words text-ink-900">{children}</dd></div>;

const Row = ({ id, name, detail, right, suspended, onOpen }) => (
  <li>
    <button type="button" data-open={id} onClick={onOpen} className="flex w-full flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-3 text-left hover:bg-primary-50">
      <span className="min-w-0"><span className="block break-words text-sm font-medium text-ink-900">{name}{suspended && <Suspended />}</span><span className="block break-words text-xs text-gray-500">{detail}</span></span>
      <span className="text-xs text-gray-500">{right}</span>
    </button>
  </li>
);

const History = ({ list }) => (list.length ? (
  <section className={CARD}>
    <h3 className="mb-2 font-display text-base font-semibold text-ink-900">History</h3>
    <ul data-history className="divide-y divide-gray-100 text-sm">
      {list.map((e) => <li key={e.id} className="py-2"><p className="break-words text-ink-900">{HISTORY_WORDS[e.action] || e.action}{e.next?.plan ? `: ${e.next.plan}${e.next.until ? ` until ${dateText(e.next.until)}` : ''}` : ''}{e.reason ? ` · ${e.reason}` : ''}</p><p className="break-words text-xs text-gray-500">{e.by ? `${e.by} · ` : ''}{dateText(e.at)}</p></li>)}
    </ul>
  </section>
) : null);

export const People = ({ onOpen }) => (
  <SearchList id="people" label="Find a person" placeholder="Name, email or number" useList={(q) => useAdminCustomersQuery({ kind: 'users', ...q })} choices={STATUS} empty="No one matches that.">
    {(u) => <Row key={u.id} id={u.id} name={u.name} suspended={u.status === 'suspended'} detail={`${u.email} · #${u.id}`} right={`${u.administrator ? `${u.administrator} · ` : ''}${u.businesses === 1 ? '1 business' : `${u.businesses} businesses`}`} onOpen={() => onOpen(u.id)} />}
  </SearchList>
);

export const Businesses = ({ onOpen, named }) => (
  <SearchList id="businesses" label="Find a business" placeholder={named ? 'Business name, a member’s email or number' : 'Business name or number'} useList={(q) => useAdminCustomersQuery({ kind: 'businesses', ...q })} choices={{ ...STATUS, all: 'All' }} empty="No business matches that.">
    {(b) => <Row key={b.id} id={b.id} name={b.name} suspended={b.status === 'suspended'} detail={named ? `${b.owner ? b.owner.email : 'No owner'} · #${b.id}` : `#${b.id}`} right={standingText(b)} onOpen={() => onOpen(b.id)} />}
  </SearchList>
);

export function Person({ id, permissions, onBack, onBusiness }) {
  const { data, error, refetch } = useAdminCustomerQuery({ kind: 'users', id });
  const [open, setOpen] = useState(false);
  const [notice, setNotice] = useState('');
  if (error) return <ErrorState error={error} onRetry={refetch} />;
  if (!data) return <Skeleton lines={6} />;
  return (
    <div id="person" className="flex flex-col gap-4">
      <button type="button" data-back onClick={onBack} className={`self-start ${LINK}`}>Back to the list</button>
      <Notice message={notice} />
      <section className={CARD}>
        <h2 className="break-words font-display text-lg font-semibold text-ink-900">{data.name}{data.status === 'suspended' && <Suspended />}</h2>
        <dl className="mt-2 divide-y divide-gray-100 text-sm">
          <Fact label="Email">{data.email}{data.verified ? '' : ' (not verified)'}</Fact>
          <Fact label="Joined">{dateText(data.createdAt)}</Fact>
          <Fact label="Last sign-in">{data.lastLoginAt ? dateText(data.lastLoginAt) : 'never'}</Fact>
          <Fact label="Open sessions">{data.openSessions}</Fact>
          {data.administrator && <Fact label="Administrator">{data.administrator}</Fact>}
          {data.suspendedAt && <Fact label="Suspended">{dateText(data.suspendedAt)}</Fact>}
        </dl>
        {permissions.includes('accounts.suspend') && (data.administrator && data.status === 'active'
          ? <p className="mt-3 text-xs text-gray-500">An administrator cannot be suspended here. Remove their admin access on the Administrators page first.</p>
          : <button type="button" data-status onClick={() => { setNotice(''); setOpen(true); }} className={`mt-3 ${data.status === 'active' ? 'text-sm font-medium text-danger-700 hover:underline' : LINK}`}>{data.status === 'active' ? 'Suspend this person' : 'Restore this person'}</button>)}
      </section>
      <section className={CARD}>
        <h3 className="mb-1 font-display text-base font-semibold text-ink-900">Businesses</h3>
        {!data.businesses.length ? <p className="text-sm text-gray-500">None.</p> : (
          <ul className="divide-y divide-gray-100 text-sm">{data.businesses.map((b) => <li key={b.id} className="flex flex-wrap justify-between gap-2 py-2"><button type="button" data-business={b.id} onClick={() => onBusiness(b.id)} className={`min-w-0 break-words text-left ${LINK}`}>{b.name}</button><span className="text-gray-500">{ROLE_WORDS[b.role] || b.role}{b.status === 'suspended' && <Suspended />}</span></li>)}</ul>
        )}
      </section>
      <History list={data.history} />
      {open && <PersonStatus person={data} onClose={() => setOpen(false)} onDone={(text) => { setOpen(false); setNotice(text); }} />}
    </div>
  );
}

export function Business({ id, permissions, onBack, onPerson }) {
  const { data, error, refetch } = useAdminCustomerQuery({ kind: 'businesses', id });
  const [open, setOpen] = useState(null); // 'status' | 'free' | 'end-free'
  const [notice, setNotice] = useState('');
  if (error) return <ErrorState error={error} onRetry={refetch} />;
  if (!data) return <Skeleton lines={8} />;
  const close = () => setOpen(null);
  const done = (text) => { close(); setNotice(text); };
  const show = (what) => () => { setNotice(''); setOpen(what); };
  const c = data.connections;
  return (
    <div id="business" className="flex flex-col gap-4">
      <button type="button" data-back onClick={onBack} className={`self-start ${LINK}`}>Back to the list</button>
      <Notice message={notice} />
      <section className={CARD}>
        <h2 className="break-words font-display text-lg font-semibold text-ink-900">{data.name} <span className="text-sm font-normal text-gray-400">#{data.id}</span>{data.status === 'suspended' && <Suspended />}</h2>
        <dl className="mt-2 divide-y divide-gray-100 text-sm">
          <Fact label="Plan">{data.plan || 'None'}{data.paidUntil ? `, paid until ${dateText(data.paidUntil)}` : ''}</Fact>
          <Fact label="Free access"><span data-free>{data.freeAccess ? `${data.freeAccess.plan}, ${data.freeAccess.until ? `until ${dateText(data.freeAccess.until)}` : 'no end date'}` : 'None'}</span></Fact>
          <Fact label="Credits">{data.credits === null ? 'Not shown to your role' : data.credits.toLocaleString('en-IN')} · {MODE_WORDS[data.mode] || data.mode}</Fact>
          <Fact label="Connected">{`${c.social} social, ${c.meta} Meta ads, ${c.google} Google Ads, ${c.stores} store(s)`}</Fact>
          <Fact label="Scheduled posts">{data.scheduledPosts}</Fact>
          <Fact label="Live ad campaigns">{data.liveCampaigns}</Fact>
          <Fact label="Created">{dateText(data.createdAt)}</Fact>
          {data.suspendedAt && <Fact label="Suspended">{dateText(data.suspendedAt)}</Fact>}
        </dl>
        <div className="mt-3 flex flex-wrap gap-5">
          {permissions.includes('access.complimentary') && !data.paidUntil && <button type="button" data-give-free onClick={show('free')} className={LINK}>{data.freeAccess ? 'Change free access' : 'Give free access'}</button>}
          {permissions.includes('access.complimentary') && data.freeAccess && <button type="button" data-end-free onClick={show('end-free')} className={LINK}>End free access</button>}
          {permissions.includes('accounts.suspend') && <button type="button" data-status onClick={show('status')} className={data.status === 'active' ? 'text-sm font-medium text-danger-700 hover:underline' : LINK}>{data.status === 'active' ? 'Suspend this business' : 'Restore this business'}</button>}
        </div>
        {permissions.includes('access.complimentary') && data.paidUntil && <p className="mt-2 text-xs text-gray-500">Free access can be given when the paid term ends. Until then, add credits in Credit Management.</p>}
      </section>
      <section className={CARD}>
        <h3 className="mb-1 font-display text-base font-semibold text-ink-900">People</h3>
        {!data.members ? <p id="people-hidden" className="text-sm text-gray-600">{peopleText(data.people)}. {PEOPLE_HIDDEN}</p> : <ul className="divide-y divide-gray-100 text-sm">{data.members.map((p) => <li key={p.id} className="flex flex-wrap justify-between gap-2 py-2"><button type="button" data-person={p.id} onClick={() => onPerson(p.id)} className={`min-w-0 break-all text-left ${LINK}`}>{p.name} · {p.email}</button><span className="text-gray-500">{ROLE_WORDS[p.role] || p.role}{p.status === 'suspended' && <Suspended />}</span></li>)}</ul>}
      </section>
      <History list={data.history} />
      {open === 'status' && <BusinessStatus business={data} onClose={close} onDone={done} />}
      {open === 'free' && <FreeAccess business={data} onClose={close} onDone={done} />}
      {open === 'end-free' && <EndFreeAccess business={data} onClose={close} onDone={done} />}
    </div>
  );
}
