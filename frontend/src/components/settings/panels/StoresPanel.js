import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { useSelector } from 'react-redux';
import Button from '../../common/Button';
import FormError from '../../common/FormError';
import Notice from '../../common/Notice';
import Section from '../../home/Section';
import { useGetOrganizationQuery } from '../../../store/api/organizationApi';
import { useGetStoresQuery, useGetStoreConnectUrlMutation, useSetStoreSendingMutation, useDisconnectStoreMutation } from '../../../store/api/storesApi';
import { orderStatus, checkShop, metaSteps, countsLine, money, lastOrderText, DUPLICATE_WARNING, PRIVACY_LINE } from '../../../utils/stores';

const TONE = { good: 'bg-emerald-50 text-emerald-700', info: 'bg-primary-50 text-primary-700', warn: 'bg-amber-50 text-amber-700', bad: 'bg-danger-50 text-danger-600', muted: 'bg-gray-100 text-gray-600' };
const msgOf = (e) => e?.data?.error?.message || e?.data?.message;

function ConnectBox({ organizationId, provider }) {
  const [shop, setShop] = useState('');
  const [problem, setProblem] = useState('');
  const [getUrl, { isLoading, error }] = useGetStoreConnectUrlMutation();
  const go = async (e) => {
    e.preventDefault();
    const c = checkShop(shop);
    if (!c.ok) { setProblem(c.message); return; }
    setProblem('');
    const r = await getUrl({ organizationId, provider: provider.provider, shop: c.shop });
    if (r.data?.url) window.location.href = r.data.url;
  };
  return (
    <form id="connect-store" onSubmit={go} className="rounded-2xl border border-gray-200 bg-white p-4">
      <label htmlFor="shop-address" className="text-sm font-medium text-gray-700">Your {provider.label} address</label>
      <div className="mt-1.5 flex flex-wrap gap-2">
        <input id="shop-address" value={shop} onChange={(e) => { setShop(e.target.value); setProblem(''); }} placeholder="mystore.myshopify.com" autoComplete="off" spellCheck={false}
          className="min-w-0 flex-1 rounded-lg border border-gray-300 bg-white px-3.5 py-2.5 text-sm text-ink-900 shadow-sm outline-none placeholder:text-gray-400 focus:border-primary-500 focus:ring-2 focus:ring-primary-200" />
        <Button type="submit" isLoading={isLoading}>Connect {provider.label}</Button>
      </div>
      <p className="mt-1.5 text-xs text-gray-500">It ends in .myshopify.com. You can find it in Shopify under Settings → Domains. You will be taken to Shopify to approve; we only ask to read your orders.</p>
      <FormError message={problem || msgOf(error)} />
    </form>
  );
}

function StoreCard({ c, canEdit, organizationId }) {
  const [setSending, { isLoading: toggling, error: toggleError }] = useSetStoreSendingMutation();
  const [disconnect, { isLoading: leaving, error: leaveError }] = useDisconnectStoreMutation();
  const [sure, setSure] = useState(false);
  const live = c.status === 'connected';
  return (
    <li data-store={c.id} data-status={c.status} className="rounded-2xl border border-gray-200 bg-white p-4">
      <div className="flex flex-wrap items-center gap-2">
        <span aria-hidden className={`h-2 w-2 shrink-0 rounded-full ${live ? 'bg-emerald-500' : 'bg-gray-300'}`} />
        <span className="min-w-0 flex-1 truncate text-sm font-medium text-ink-900">{c.shopDomain}</span>
        <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${live ? TONE.good : TONE.muted}`}>{live ? 'Connected' : 'Disconnected'}</span>
      </div>
      <p data-counts className="mt-1 text-xs text-gray-500">{live ? `${countsLine(c.counts)} · ${lastOrderText(c.lastOrderAt)}` : 'Orders from this store are no longer being received.'}</p>
      {c.lastError && <p data-store-error className="mt-1 text-xs text-danger-600">{c.lastError}</p>}
      {live && canEdit && (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-sm text-gray-700">
            <input type="checkbox" checked={c.sendToMeta} disabled={toggling} onChange={(e) => setSending({ organizationId, connectionId: c.id, sendToMeta: e.target.checked })} />
            Send purchases to Meta
          </label>
          <span className="flex-1" />
          {!sure ? <button type="button" onClick={() => setSure(true)} className="text-xs font-medium text-gray-500 hover:text-danger-600">Disconnect</button> : (
            <span className="flex items-center gap-2 text-xs">
              <span className="text-gray-600">Stop receiving orders from this store?</span>
              <button type="button" disabled={leaving} onClick={() => disconnect({ organizationId, connectionId: c.id })} className="font-medium text-danger-600">Yes, disconnect</button>
              <button type="button" onClick={() => setSure(false)} className="font-medium text-gray-500">Cancel</button>
            </span>
          )}
        </div>
      )}
      <FormError message={msgOf(toggleError) || msgOf(leaveError)} />
    </li>
  );
}

// Settings > Connected accounts > Online store. Connect a store, and every real sale is reported to Meta so ads learn from what actually sells.
export default function StoresPanel() {
  const router = useRouter();
  const organizationId = useSelector((state) => state.workspace.activeOrganizationId);
  const skip = { skip: !organizationId };
  const stores = useGetStoresQuery(organizationId, skip);
  const canEdit = useGetOrganizationQuery(organizationId, skip).data?.organization?.role !== 'viewer';
  const [banner, setBanner] = useState(null);

  useEffect(() => {
    if (!router.isReady) return;
    const { connected, error } = router.query;
    if (connected) setBanner({ error: false, text: 'Store connected. New orders will now be reported to Meta.' });
    else if (error) setBanner({ error: true, text: String(Array.isArray(error) ? error[0] : error) });
    if (connected || error) router.replace('/settings/accounts?view=stores', undefined, { shallow: true });
  }, [router.isReady, router.query]);

  const data = stores.data;
  const connections = data?.connections || [];
  const live = connections.filter((c) => c.status === 'connected');
  const provider = (data?.providers || []).find((p) => p.available);
  const steps = live.length ? metaSteps(data?.meta) : [];

  return (
    <div id="stores-panel" className="mt-2 flex flex-col gap-6">
      <p className="text-sm text-gray-600">Connect your online store and every real sale is reported to Meta, even when a browser blocks tracking. Meta then learns which ads bring paying customers.</p>
      {banner && <p id="stores-banner" data-error={banner.error ? '1' : '0'} className={`rounded-lg px-3.5 py-2.5 text-sm ${banner.error ? 'bg-danger-50 text-danger-600' : 'bg-emerald-50 text-emerald-700'}`}>{banner.text}</p>}

      <Section id="your-stores" title="Your stores" state={stores} lines={2}>
        {connections.length > 0 && <ul className="flex flex-col gap-3">{connections.map((c) => <StoreCard key={c.id} c={c} canEdit={canEdit} organizationId={organizationId} />)}</ul>}
        {connections.length === 0 && <p id="no-stores" className="text-sm text-gray-500">No store is connected yet.</p>}
        {canEdit && provider && <div className="mt-3"><ConnectBox organizationId={organizationId} provider={provider} /></div>}
        {data && !provider && <p id="not-available" className="mt-3 text-sm text-gray-500">Connecting a store is not switched on yet.</p>}
        {data && !canEdit && <p className="mt-3 text-xs text-gray-500">Only people who can edit this workspace can connect or change a store.</p>}
      </Section>

      {steps.length > 0 && (
        <div id="meta-steps" className="rounded-xl border border-amber-200 bg-amber-50 p-4">
          <p className="text-sm font-medium text-ink-900">Orders are waiting for Meta</p>
          <ul className="mt-1 list-disc pl-5 text-sm text-amber-800">{steps.map((s) => <li key={s.key}><Link href={s.href} className="font-medium underline">{s.text}</Link></li>)}</ul>
          <p className="mt-1 text-xs text-amber-700">Nothing is lost: waiting orders are sent as soon as this is done (Meta accepts sales from the last 7 days).</p>
        </div>
      )}

      {live.length > 0 && <div id="duplicate-warning" role="note" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"><span className="font-medium">Avoid counting sales twice. </span>{DUPLICATE_WARNING}</div>}

      {data && live.length > 0 && (
        <Section id="recent-orders" title="Latest orders" lines={2} empty={data.recentOrders.length === 0 ? 'No orders have arrived yet. New orders appear here within a minute of being placed.' : null}>
          <div className="overflow-x-auto rounded-2xl border border-gray-200 bg-white">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-gray-100 text-xs text-gray-500"><tr><th className="px-4 py-2 font-medium">Order</th><th className="px-4 py-2 font-medium">Amount</th><th className="px-4 py-2 font-medium">Placed</th><th className="px-4 py-2 font-medium">Meta</th></tr></thead>
              <tbody className="divide-y divide-gray-100">
                {data.recentOrders.map((o) => { const st = orderStatus(o.metaStatus); return (
                  <tr key={o.id} data-order={o.id} data-meta={o.metaStatus}>
                    <td className="px-4 py-2 text-ink-900">{o.orderNumber || `#${o.id}`}</td>
                    <td className="px-4 py-2">{money(o.total, o.currency)}</td>
                    <td className="px-4 py-2 text-gray-500">{new Date(o.placedAt).toLocaleString()}</td>
                    <td className="px-4 py-2"><span className={`rounded-full px-2 py-0.5 text-xs font-medium ${TONE[st.tone]}`}>{st.label}</span>{o.metaNote && <span className="mt-0.5 block text-xs text-gray-500">{o.metaNote}</span>}</td>
                  </tr>
                ); })}
              </tbody>
            </table>
          </div>
        </Section>
      )}
      <Notice message={PRIVACY_LINE} />
    </div>
  );
}
