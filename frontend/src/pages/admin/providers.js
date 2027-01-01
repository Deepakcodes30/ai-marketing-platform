import { useState } from 'react';
import PageHeader from '../../components/common/PageHeader';
import AdminShell from '../../components/admin/AdminShell';
import Notice from '../../components/common/Notice';
import { MonthView, ActionView } from '../../components/admin/CostMonth';
import CostPrices from '../../components/admin/CostPrices';
import CostInvoices from '../../components/admin/CostInvoices';
import { COST_TABS } from '../../utils/adminCosts';

function Costs({ admin }) {
  const canManage = admin.permissions.includes('providers.manage');
  const [tab, setTab] = useState('month');
  const [message, setMessage] = useState('');
  const show = (key) => { setTab(key); setMessage(''); };
  return (
    <>
      <PageHeader title="AI Provider & Cost" description="What the AI calls cost us and what is left from what customers pay. Nothing here changes what a customer is charged." />
      <div role="tablist" aria-label="AI Provider & Cost" className="mb-4 flex flex-wrap gap-2">
        {COST_TABS.map(([key, label]) => (
          <button key={key} type="button" role="tab" id={`tab-${key}`} aria-selected={tab === key} onClick={() => show(key)}
            className={`rounded-full border px-3.5 py-1.5 text-sm font-medium ${tab === key ? 'border-primary-500 bg-primary-50 text-primary-700' : 'border-gray-200 bg-white text-gray-600 hover:bg-gray-50'}`}>{label}</button>
        ))}
      </div>
      {message && <div className="mb-4"><Notice message={message} /></div>}
      {tab === 'month' && <MonthView />}
      {tab === 'actions' && <ActionView />}
      {tab === 'prices' && <CostPrices canManage={canManage} notify={setMessage} />}
      {tab === 'invoices' && <CostInvoices canManage={canManage} notify={setMessage} />}
    </>
  );
}

export default function AdminProvidersPage() {
  return <AdminShell section="providers">{(admin) => <Costs admin={admin} />}</AdminShell>;
}
