import { useState } from 'react';
import PageHeader from '../../components/common/PageHeader';
import AdminShell from '../../components/admin/AdminShell';
import CreditChange, { errorText, Problems, Confirmation } from '../../components/admin/CreditChange';
import BusinessCredits from '../../components/admin/BusinessCredits';
import Modal from '../../components/common/Modal';
import TextField from '../../components/common/TextField';
import Button from '../../components/common/Button';
import FormError from '../../components/common/FormError';
import Notice from '../../components/common/Notice';
import { Skeleton, ErrorState } from '../../components/common/states';
import { useAdminCreditCatalogQuery, useAdminCreditHistoryQuery, useAdminCreatePackMutation, useAdminCancelCreditChangeMutation, useAdminCreditCheckQuery } from '../../store/api/adminApi';
import { CREDIT_TABS, costLabel, packLabel, versionLabel, actionForm, actionValues, packForm, packValues, RULE_FIELDS, rulesForm, rulesValues, FINDING_WORDS } from '../../utils/adminCredits';
import { dateText, STATE_WORDS, SOURCE_WORDS } from '../../utils/adminPricing';

const LINK = 'text-sm font-medium text-primary-600 hover:underline';
const CARD = 'rounded-2xl border border-gray-200 bg-white';
const Badge = ({ children }) => <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-600">{children}</span>;

const Check = ({ id, checked, onChange, children }) => (
  <label htmlFor={id} className="flex items-center gap-2 text-sm text-gray-700">
    <input id={id} type="checkbox" className="h-4 w-4 rounded border-gray-300 text-primary-600 focus:ring-primary-200" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    {children}
  </label>
);

const actionFields = (form, set) => (
  <>
    <Check id="charged" checked={form.charged} onChange={(v) => set('charged', v)}>Charge for this</Check>
    {form.charged && <TextField id="credits" inputMode="numeric" label="Credits per request" hint="Taken once per request, however many pictures it makes." value={form.credits} onChange={(e) => set('credits', e.target.value)} />}
  </>
);
const packFields = (form, set) => (
  <>
    <div className="grid gap-4 sm:grid-cols-2">
      <TextField id="pack-credits" inputMode="numeric" label="Credits in the pack" value={form.credits} onChange={(e) => set('credits', e.target.value)} />
      <TextField id="pack-price" inputMode="decimal" label="Price (₹, before GST)" value={form.price} onChange={(e) => set('price', e.target.value)} />
    </div>
    <Check id="pack-onsale" checked={form.onSale} onChange={(v) => set('onSale', v)}>On sale</Check>
  </>
);
const ruleFields = (labels) => (form, set) => RULE_FIELDS.map((f) => <TextField key={f.key} id={`rule-${f.key}`} inputMode="numeric" label={labels[f.key]} hint={f.hint} value={form[f.key]} onChange={(e) => set(f.key, e.target.value)} />);

// A scheduled change to one thing, with the way to call it off.
const Scheduled = ({ kind, item, canPublish, onCancel }) => (item.scheduled ? (
  <div data-scheduled className="mt-2 w-full rounded-xl border border-primary-100 bg-primary-50 p-3 text-sm text-primary-700">
    <p className="font-medium">Changes on {dateText(item.scheduled.effectiveAt)}</p>
    {item.scheduled.changes.map((c) => <p key={c.field}>{c.label}: {c.from} → {c.to}</p>)}
    <p className="mt-1 break-words text-xs">{item.scheduled.by}{item.scheduled.reason ? ` · ${item.scheduled.reason}` : ''}</p>
    {canPublish && <button type="button" data-cancel-change onClick={() => onCancel(kind, item)} className={`mt-1 ${LINK}`}>Cancel this change</button>}
  </div>
) : null);

const Actions = ({ item, canPublish, onEdit, onHistory }) => (
  <span className="flex gap-4">
    {canPublish && <button type="button" data-edit onClick={onEdit} disabled={!!item.scheduled} title={item.scheduled ? 'Cancel the scheduled change first' : undefined} className={`${LINK} disabled:cursor-not-allowed disabled:opacity-50`}>Edit</button>}
    <button type="button" data-history onClick={onHistory} className={LINK}>History</button>
  </span>
);

function ActionCosts({ data, canPublish, open }) {
  const [filter, setFilter] = useState('');
  const shown = data.actions.filter((a) => `${a.name} ${a.id}`.toLowerCase().includes(filter.trim().toLowerCase()));
  return (
    <>
      <p id="charge-unit" className="mb-3 text-sm text-gray-600">Each cost is taken once per request, however many pictures the request makes: a carousel costs the same with few slides or many. In a content batch, each post counts as one request. Charging per picture is not available yet.</p>
      <div className="mb-3"><TextField id="action-filter" label="Find an action" value={filter} onChange={(e) => setFilter(e.target.value)} /></div>
      <ul id="action-costs" className={`${CARD} divide-y divide-gray-100`}>
        {shown.map((a) => (
          <li key={a.id} data-action={a.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-3">
            <span className="min-w-0 flex-1 text-sm font-medium text-ink-900">{a.name} {a.provisional && <Badge>Not confirmed yet</Badge>}</span>
            <span className="text-sm text-gray-600" data-cost>{costLabel(a.current)}</span>
            <Actions item={a} canPublish={canPublish} onEdit={() => open({ type: 'edit', kind: 'action', item: a })} onHistory={() => open({ type: 'history', kind: 'action', item: a })} />
            <Scheduled kind="action" item={a} canPublish={canPublish} onCancel={(kind, item) => open({ type: 'cancel', kind, item })} />
          </li>
        ))}
        {!shown.length && <li className="px-4 py-3 text-sm text-gray-500">No action matches that.</li>}
      </ul>
    </>
  );
}

function Packs({ data, canPublish, open }) {
  return (
    <>
      {canPublish && <div className="mb-3"><Button type="button" id="new-pack" onClick={() => open({ type: 'new-pack' })}>New credit pack</Button></div>}
      <ul id="credit-packs" className={`${CARD} divide-y divide-gray-100`}>
        {data.packs.map((p) => (
          <li key={p.id} data-pack={p.name} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-3">
            <span className="min-w-0 flex-1 text-sm font-medium text-ink-900" data-pack-text>{packLabel(p.current)}</span>
            <Actions item={p} canPublish={canPublish} onEdit={() => open({ type: 'edit', kind: 'pack', item: p })} onHistory={() => open({ type: 'history', kind: 'pack', item: p })} />
            <Scheduled kind="pack" item={p} canPublish={canPublish} onCancel={(kind, item) => open({ type: 'cancel', kind, item })} />
          </li>
        ))}
      </ul>
    </>
  );
}

function Rules({ data, canPublish, open }) {
  const r = data.rules;
  return (
    <section id="credit-rules" className={`${CARD} p-5`}>
      <dl className="flex flex-col gap-2 text-sm">
        {RULE_FIELDS.map((f) => <div key={f.key} data-rule={f.key} className="flex flex-wrap justify-between gap-2"><dt className="text-gray-600">{data.ruleLabels[f.key]}</dt><dd className="font-medium text-ink-900">{r.current[f.key]}</dd></div>)}
        <div className="flex flex-wrap justify-between gap-2"><dt className="text-gray-600">Monthly plan credits expire</dt><dd className="font-medium text-ink-900">On the 1st of each month (UTC)</dd></div>
      </dl>
      <div className="mt-4"><Actions item={r} canPublish={canPublish} onEdit={() => open({ type: 'edit', kind: 'policy', item: r })} onHistory={() => open({ type: 'history', kind: 'policy', item: r })} /></div>
      <Scheduled kind="policy" item={r} canPublish={canPublish} onCancel={(kind, item) => open({ type: 'cancel', kind, item })} />
    </section>
  );
}

function LedgerCheck() {
  const { data, error, refetch, isFetching } = useAdminCreditCheckQuery();
  if (error) return <ErrorState error={error} onRetry={refetch} />;
  if (!data) return <Skeleton lines={3} />;
  return (
    <section id="ledger-check" className={`${CARD} p-5`}>
      <p data-result className={`text-sm font-semibold ${data.ok ? 'text-ink-900' : 'text-danger-700'}`}>{data.ok ? (data.warnings ? `Every credit adds up. ${data.warnings} warning(s) to look at.` : 'Every credit adds up.') : `${data.errors} problem(s) found.`}</p>
      <p className="mt-1 text-xs text-gray-500">Checked {dateText(data.checkedAt)}. For each business, what its credit lots hold must equal the sum of its ledger entries. Nothing is changed.</p>
      {data.findings.length > 0 && <ul className="mt-3 divide-y divide-gray-100 text-sm">{data.findings.map((f, i) => <li key={i} className="py-2 text-gray-700">{FINDING_WORDS[f.severity] || f.severity}{f.organizationId ? ` · business #${f.organizationId}` : ''}: {f.text}</li>)}</ul>}
      <div className="mt-4"><Button type="button" id="check-again" onClick={refetch} isLoading={isFetching}>Check again</Button></div>
    </section>
  );
}

const pathOf = (kind, item) => ({ action: `actions/${item.id}`, pack: `packs/${item.id}`, policy: 'rules' }[kind]);

function History({ kind, item, onClose }) {
  const { data, error, refetch } = useAdminCreditHistoryQuery(pathOf(kind, item));
  return (
    <Modal isOpen onClose={onClose} title={`History: ${kind === 'pack' ? packLabel(item.current) : item.name}`} size="xl">
      {error ? <ErrorState error={error} onRetry={refetch} /> : !data ? <Skeleton lines={4} /> : (
        <ul id="credit-history" className="divide-y divide-gray-100">
          {data.versions.map((v) => (
            <li key={v.id} className="py-3 text-sm">
              <p className="font-medium text-ink-900">{STATE_WORDS[v.state]} · {v.source === 'backfill' ? 'from the start' : dateText(v.effectiveAt)}</p>
              <p className="text-gray-600">{versionLabel(kind, v.values)}</p>
              <p className="break-words text-xs text-gray-500">{SOURCE_WORDS[v.source] || v.source}{v.by ? ` by ${v.by}` : ''}{v.reason ? `: ${v.reason}` : ''}{v.cancelledBy ? ` · cancelled by ${v.cancelledBy}: ${v.cancelReason}` : ''}</p>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}

function CancelChange({ kind, item, onClose, onDone }) {
  const [cancel, { isLoading, error }] = useAdminCancelCreditChangeMutation();
  const [reason, setReason] = useState('');
  const [password, setPassword] = useState('');
  const submit = async (e) => {
    e.preventDefault();
    try { await cancel({ kind, id: item.scheduled.versionId, reason, password }).unwrap(); onDone('The scheduled change was cancelled.'); } catch { /* shown below */ }
  };
  return (
    <Modal isOpen onClose={onClose} title="Cancel scheduled change">
      <form id="credit-cancel" onSubmit={submit} className="flex flex-col gap-4">
        <p className="text-sm text-gray-600">Nothing changes. The change planned for {dateText(item.scheduled.effectiveAt)} will not happen.</p>
        <FormError message={errorText(error)} />
        <Confirmation reason={reason} setReason={setReason} password={password} setPassword={setPassword} />
        <Button type="submit" isLoading={isLoading}>Cancel the change</Button>
      </form>
    </Modal>
  );
}

function NewPack({ onClose, onDone }) {
  const [create, { isLoading, error }] = useAdminCreatePackMutation();
  const [form, setForm] = useState(() => packForm(null));
  const [problems, setProblems] = useState([]);
  const [reason, setReason] = useState('');
  const [password, setPassword] = useState('');
  const set = (key, value) => setForm((f) => ({ ...f, [key]: value }));
  const submit = async (e) => {
    e.preventDefault();
    const built = packValues(form);
    setProblems(built.problems || []);
    if (built.problems) return;
    try { await create({ values: built.values, reason, password }).unwrap(); onDone('The new credit pack was created.'); } catch { /* shown below */ }
  };
  return (
    <Modal isOpen onClose={onClose} title="New credit pack" size="xl">
      <form id="pack-new" onSubmit={submit} className="flex flex-col gap-4" noValidate>
        <Problems list={problems} />
        <FormError message={errorText(error)} />
        {packFields(form, set)}
        <Confirmation reason={reason} setReason={setReason} password={password} setPassword={setPassword} />
        <Button type="submit" isLoading={isLoading} disabled={isLoading || reason.trim().length < 3 || !password}>Create pack</Button>
      </form>
    </Modal>
  );
}

function Editor({ open, labels, onClose, onDone }) {
  const { kind, item } = open;
  const setup = {
    action: { title: `Cost of “${item.name}”`, initial: () => actionForm(item.current), fields: actionFields, toValues: actionValues },
    pack: { title: 'Edit credit pack', initial: () => packForm(item.current), fields: packFields, toValues: packValues },
    policy: { title: 'Edit credit rules', initial: () => rulesForm(item.current), fields: ruleFields(labels), toValues: rulesValues(labels) },
  }[kind];
  return <CreditChange {...setup} path={pathOf(kind, item)} versionId={item.versionId} onClose={onClose} onDone={onDone} />;
}

function Credits({ admin }) {
  const [tab, setTab] = useState('actions');
  const [open, setOpen] = useState(null); // { type: 'edit' | 'history' | 'cancel' | 'new-pack', kind, item }
  const [notice, setNotice] = useState('');
  const catalogTab = tab === 'actions' || tab === 'packs' || tab === 'rules';
  const { data, error, refetch } = useAdminCreditCatalogQuery(undefined, { skip: !catalogTab });
  const canPublish = admin.permissions.includes('pricing.publish');
  const show = (next) => { setNotice(''); setOpen(next); };
  const done = (text) => { setOpen(null); setNotice(text); };
  const close = () => setOpen(null);

  return (
    <>
      <PageHeader title="Credit Management" description="What actions cost, the credit packs, the credit rules, and each business’s balance. A paid term pays the lower of what an action cost when it was bought and what it costs now." />
      <div role="tablist" aria-label="Credit Management" className="mb-4 flex flex-wrap gap-2">
        {CREDIT_TABS.map((t) => (
          <button key={t.key} type="button" role="tab" id={`tab-${t.key}`} aria-selected={tab === t.key} onClick={() => { setTab(t.key); setNotice(''); }}
            className={`rounded-full border px-3.5 py-1.5 text-sm font-medium ${tab === t.key ? 'border-primary-500 bg-primary-50 text-primary-700' : 'border-gray-200 bg-white text-gray-600 hover:bg-gray-50'}`}>{t.label}</button>
        ))}
      </div>
      <div className="mb-4"><Notice message={notice} /></div>
      {tab === 'business' && <BusinessCredits canAdjust={admin.permissions.includes('credits.adjust')} named={admin.permissions.includes('customers.pii.view')} />}
      {tab === 'check' && <LedgerCheck />}
      {catalogTab && (error ? <ErrorState error={error} onRetry={refetch} /> : !data ? <Skeleton lines={6} /> : (
        <>
          {!data.protection && <p id="protection-off" className="mb-4 rounded-lg border border-danger-500 bg-danger-50 px-3.5 py-2.5 text-sm text-danger-700">Paid-term protection is switched off on the server (PRICING_TERM_PROTECTION). A dearer cost or tighter rule cannot be published while businesses are in a paid term.</p>}
          {data.chargedBusinesses === 0 && <p id="nobody-charged" className="mb-4 rounded-lg border border-gray-200 bg-white px-3.5 py-2.5 text-sm text-gray-600">No business is charged credits at the moment (the server’s default billing mode is {data.defaultMode}). Changes here are saved and take effect when billing is switched to enforce.</p>}
          {tab === 'actions' && <ActionCosts data={data} canPublish={canPublish} open={show} />}
          {tab === 'packs' && <Packs data={data} canPublish={canPublish} open={show} />}
          {tab === 'rules' && <Rules data={data} canPublish={canPublish} open={show} />}
          {open && open.type === 'edit' && <Editor open={open} labels={data.ruleLabels} onClose={close} onDone={done} />}
          {open && open.type === 'history' && <History kind={open.kind} item={open.item} onClose={close} />}
          {open && open.type === 'cancel' && <CancelChange kind={open.kind} item={open.item} onClose={close} onDone={done} />}
          {open && open.type === 'new-pack' && <NewPack onClose={close} onDone={done} />}
        </>
      ))}
    </>
  );
}

export default function AdminCreditsPage() {
  return <AdminShell section="credits">{(admin) => <Credits admin={admin} />}</AdminShell>;
}
