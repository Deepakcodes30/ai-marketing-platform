import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { useSelector } from 'react-redux';
import Button from '../../common/Button';
import FormError from '../../common/FormError';
import Section from '../../home/Section';
import { useGetOrganizationQuery } from '../../../store/api/organizationApi';
import { useGetStoresQuery, useGetStorePrivacyRequestsQuery, useDownloadStorePrivacyDataMutation, useGetStoreConnectUrlMutation, useSetStoreSendingMutation, useSetStoreGoogleSendingMutation, useSetupStoreMetaMutation, useSetupStoreGoogleMutation, useDisconnectStoreMutation } from '../../../store/api/storesApi';
import { useGetMetaPixelsQuery } from '../../../store/api/metaAdsApi';
import { orderStatus, checkShop, metaSteps, metaStoreStatus, privacyRequestLine, PRIVACY_INTRO, googleSteps, countsLine, money, lastOrderText, DUPLICATE_WARNING, PRIVACY_LINE, SENT_TO, RETENTION_LINE, PURPOSE_LINE, RESPONSIBILITY_LINE, CONSENT_CHECK, consentTitle, consentLine, GOOGLE_EXPLAINER, STORES_INTRO, CONNECTED_BANNER, reasonLines, GOOGLE_SECONDARY_NOTE, GOOGLE_PRIMARY_WARNING } from '../../../utils/stores';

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

// The Meta half of a store card: which ad account and Pixel this store's purchases go to. One explicit choice per store (editors); nothing is picked for them.
function MetaBlock({ c, accounts, canEdit, organizationId }) {
  const status = metaStoreStatus(c, accounts);
  const m = c.meta || {};
  const [changing, setChanging] = useState(false);
  const [acct, setAcct] = useState(m.adAccountId ? String(m.adAccountId) : accounts.length === 1 ? String(accounts[0].id) : '');
  const [pixel, setPixel] = useState(m.pixelId || '');
  const pixels = useGetMetaPixelsQuery({ organizationId, adAccountId: acct }, { skip: !acct || !(changing || status.key !== 'ready') });
  const list = pixels.data?.pixels || pixels.data || [];
  const [setup, { isLoading: saving, error }] = useSetupStoreMetaMutation();
  useEffect(() => { if (Array.isArray(list) && list.length === 1 && !pixel) setPixel(String(list[0].id)); }, [list, pixel]);
  const open = status.key === 'choose' || status.key === 'account-gone' || changing;
  const save = async () => { const r = await setup({ organizationId, connectionId: c.id, adAccountId: Number(acct), pixelId: pixel }); if (!r.error) setChanging(false); };
  return (
    <div data-meta-block={c.id} data-meta-status={status.key} className="mt-4 border-t border-gray-100 pt-3">
      <p className="text-sm font-medium text-ink-900">Meta Ads</p>
      <p data-meta-line className={`mt-0.5 text-xs ${status.key === 'ready' ? 'text-gray-600' : 'text-amber-800'}`}>{status.text}</p>
      {status.key === 'no-account' && <Link href="/ads/campaigns?view=manage&platform=meta" className="mt-1 inline-block text-sm font-medium text-primary-600 underline">Connect your Meta ad account</Link>}
      {canEdit && status.key !== 'no-account' && !open && <button type="button" onClick={() => setChanging(true)} className="mt-1 text-xs font-medium text-primary-600 hover:underline">Change</button>}
      {canEdit && status.key !== 'no-account' && open && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <select aria-label="Meta ad account" value={acct} onChange={(e) => { setAcct(e.target.value); setPixel(''); }} className="rounded-lg border border-gray-300 bg-white px-2 py-1.5 text-sm">
            <option value="">Choose ad account</option>
            {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
          <select aria-label="Meta Pixel" value={pixel} disabled={!acct || pixels.isFetching} onChange={(e) => setPixel(e.target.value)} className="rounded-lg border border-gray-300 bg-white px-2 py-1.5 text-sm disabled:opacity-60">
            <option value="">{pixels.isFetching ? 'Loading Pixels…' : 'Choose Pixel'}</option>
            {(Array.isArray(list) ? list : []).map((p) => <option key={p.id} value={p.id}>{p.name || p.id}</option>)}
          </select>
          <Button type="button" isLoading={saving} disabled={!acct || !pixel} onClick={save}>Save</Button>
          {changing && <button type="button" onClick={() => setChanging(false)} className="text-xs font-medium text-gray-500">Cancel</button>}
        </div>
      )}
      {!canEdit && status.key !== 'ready' && <p className="mt-1 text-xs text-gray-500">Ask someone who can edit this workspace to choose it.</p>}
      <FormError message={msgOf(error) || (pixels.error ? "Couldn't load this ad account's Pixels." : '')} />
    </div>
  );
}


// What a platform receives, in full, with the retention and the owner's responsibility. Shown in the consent step and once at the bottom of the screen.
function SharingDetails({ platform }) {
  const t = SENT_TO[platform];
  return (
    <div data-sharing={platform} className="text-xs text-gray-700">
      <p className="font-medium text-ink-900">{consentTitle(platform)}</p>
      <ul className="mt-1 list-disc pl-4">{t.items.map((i) => <li key={i}>{i}</li>)}</ul>
      <p className="mt-2">{PURPOSE_LINE}</p>
      <p className="mt-1">{RETENTION_LINE}</p>
      <p className="mt-1">{RESPONSIBILITY_LINE}</p>
    </div>
  );
}

// The switch for one platform. Turning it OFF is one click. Turning it ON first shows exactly what is shared and asks for a confirmation, which the server records and requires.
function SendSwitch({ platform, label, on, consent, busy, onChange }) {
  const [asking, setAsking] = useState(false);
  const [sure, setSure] = useState(false);
  const when = consentLine(consent, platform);
  return (
    <div data-send-switch={platform} className="flex flex-col gap-1">
      <label className="flex items-center gap-2 text-sm text-gray-700">
        <input type="checkbox" checked={on} disabled={busy} onChange={(e) => { if (!e.target.checked) { setAsking(false); onChange(false); } else { setSure(false); setAsking(true); } }} />
        {label}
      </label>
      {on && when && <span data-consent-when className="pl-6 text-xs text-gray-500">{when}</span>}
      {asking && !on && (
        <div data-consent-box={platform} className="mt-1 rounded-lg border border-amber-200 bg-amber-50 p-3">
          <SharingDetails platform={platform} />
          <label className="mt-2 flex items-start gap-2 text-xs text-gray-800">
            <input type="checkbox" data-consent-confirm checked={sure} onChange={(e) => setSure(e.target.checked)} className="mt-0.5" />
            <span>{CONSENT_CHECK}</span>
          </label>
          <div className="mt-2 flex items-center gap-3">
            <Button type="button" data-consent-turn-on disabled={!sure} isLoading={busy} onClick={async () => { if (await onChange(true, true)) setAsking(false); }}>Turn on</Button>
            <button type="button" onClick={() => setAsking(false)} className="text-xs font-medium text-gray-500">Cancel</button>
          </div>
        </div>
      )}
    </div>
  );
}

// The Google half of a store card: the switch, the one-click setup (owner only), and what the sales count as.
function GoogleBlock({ c, accounts, canEdit, isOwner, organizationId }) {
  const [setSending, { isLoading: toggling, error: toggleError }] = useSetStoreGoogleSendingMutation();
  const [setup, { isLoading: settingUp, error: setupError }] = useSetupStoreGoogleMutation();
  const [pick, setPick] = useState('');
  const steps = googleSteps(accounts, c);
  const g = c.google || {};
  const ready = g.ready;
  const run = (makePrimary) => setup({ organizationId, connectionId: c.id, adAccountId: pick ? Number(pick) : undefined, makePrimary });
  return (
    <div data-google={c.id} className="mt-4 border-t border-gray-100 pt-3">
      <p className="text-sm font-medium text-ink-900">Google Ads</p>
      <p data-google-counts className="mt-0.5 text-xs text-gray-500">{countsLine(c.googleCounts, 'Google')}</p>
      {steps.map((st) => (
        <div key={st.key} data-google-step={st.key} className="mt-2 text-sm text-amber-800">
          {st.href ? <Link href={st.href} className="font-medium underline">{st.text}</Link> : (
            isOwner ? (
              <span className="flex flex-wrap items-center gap-2">
                {accounts.length > 1 && (
                  <select aria-label="Google Ads account" value={pick} onChange={(e) => setPick(e.target.value)} className="rounded-lg border border-gray-300 bg-white px-2 py-1.5 text-sm">
                    <option value="">First account</option>
                    {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                  </select>
                )}
                <Button type="button" isLoading={settingUp} onClick={() => run(false)}>{st.text}</Button>
              </span>
            ) : <span>Ask the workspace owner to set up Google reporting for this store.</span>
          )}
        </div>
      ))}
      <FormError message={msgOf(setupError) || msgOf(toggleError)} />
      {ready && (
        <div className="mt-2 flex flex-col gap-2">
          <p data-google-action className="text-xs text-gray-600">Reporting into “{g.actionName}”{g.primary ? ' (Google bids on it)' : ' (secondary)'}.</p>
          {canEdit && (
            <SendSwitch platform="google" label="Send purchases to Google Ads" on={c.sendToGoogle} consent={c.consent} busy={toggling} onChange={(on, confirmed) => setSending({ organizationId, connectionId: c.id, sendToGoogle: on, ...(confirmed ? { confirmed: true } : {}) }).unwrap().then(() => true, () => false)} />
          )}
          <p className="text-xs text-gray-500">{g.primary ? GOOGLE_PRIMARY_WARNING : GOOGLE_SECONDARY_NOTE}</p>
          {isOwner && (
            <label className="flex items-start gap-2 text-xs text-gray-600">
              <input type="checkbox" data-google-primary checked={Boolean(g.primary)} disabled={settingUp} onChange={(e) => run(e.target.checked)} className="mt-0.5" />
              <span>Let Google bid on these sales{!g.primary && <span className="block text-gray-500">{GOOGLE_PRIMARY_WARNING}</span>}</span>
            </label>
          )}
        </div>
      )}
    </div>
  );
}

function StoreCard({ c, canEdit, isOwner, accounts, metaAccounts, organizationId }) {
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
          <SendSwitch platform="meta" label="Send purchases to Meta" on={c.sendToMeta} consent={c.consent} busy={toggling} onChange={(on, confirmed) => setSending({ organizationId, connectionId: c.id, sendToMeta: on, ...(confirmed ? { confirmed: true } : {}) }).unwrap().then(() => true, () => false)} />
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
      {reasonLines(c.reasons).length > 0 && (
        <div data-reasons className="mt-2 rounded-lg bg-gray-50 px-3 py-2">
          <p className="text-xs font-medium text-gray-600">Why some orders were not sent</p>
          <ul className="mt-1 list-disc pl-4 text-xs text-gray-600">{reasonLines(c.reasons).map((r) => <li key={r.key} data-reason={r.key}>{r.text}</li>)}</ul>
        </div>
      )}
      <FormError message={msgOf(toggleError) || msgOf(leaveError)} />
      {live && <MetaBlock c={c} accounts={metaAccounts} canEdit={canEdit} organizationId={organizationId} />}
      {live && <GoogleBlock c={c} accounts={accounts} canEdit={canEdit} isOwner={isOwner} organizationId={organizationId} />}
    </li>
  );
}

// What stores passed on from shoppers: data to hand over, erasures done. Owner only (the data is personal).
function PrivacyRequests({ organizationId }) {
  const { data } = useGetStorePrivacyRequestsQuery(organizationId, { skip: !organizationId });
  const [download, { isLoading, error }] = useDownloadStorePrivacyDataMutation();
  const rows = data?.requests || [];
  const save = async (id) => {
    const r = await download({ organizationId, requestId: id });
    if (r.data?.data) {
      const url = URL.createObjectURL(new Blob([JSON.stringify(r.data.data, null, 2)], { type: 'application/json' }));
      const a = document.createElement('a'); a.href = url; a.download = `shopper-data-${id}.json`; document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
    }
  };
  if (!rows.length) return null;
  return (
    <div id="privacy-requests" className="rounded-2xl border border-gray-200 bg-white p-4">
      <p className="text-sm font-medium text-ink-900">Privacy requests</p>
      <p className="mt-0.5 text-xs text-gray-500">{PRIVACY_INTRO}</p>
      <ul className="mt-3 flex flex-col gap-2">
        {rows.map((r) => { const l = privacyRequestLine(r); return (
          <li key={r.id} data-privacy={r.id} data-privacy-kind={r.kind} data-privacy-status={r.status} className="rounded-lg bg-gray-50 px-3 py-2 text-sm">
            <span className="font-medium text-ink-900">{l.title}</span> <span className="text-xs text-gray-500">{r.shopDomain} · {l.received}</span>
            <span className={`mt-0.5 block text-xs ${l.tone === 'warn' ? 'text-amber-800' : 'text-gray-600'}`}>{l.detail}</span>
            {l.canDownload && <button type="button" disabled={isLoading} onClick={() => save(r.id)} className="mt-1 text-xs font-medium text-primary-600 hover:underline">Download the data</button>}
          </li>
        ); })}
      </ul>
      <FormError message={msgOf(error)} />
    </div>
  );
}

// Settings > Connected accounts > Online store. Connect a store and its sales are reported to Meta (once a Pixel is chosen) and to Google (sales from a Google ad click, once set up).
export default function StoresPanel() {
  const router = useRouter();
  const organizationId = useSelector((state) => state.workspace.activeOrganizationId);
  const skip = { skip: !organizationId };
  const stores = useGetStoresQuery(organizationId, skip);
  const role = useGetOrganizationQuery(organizationId, skip).data?.organization?.role;
  const canEdit = role !== 'viewer';
  const isOwner = role === 'owner';
  const [banner, setBanner] = useState(null);

  useEffect(() => {
    if (!router.isReady) return;
    const { connected, error } = router.query;
    if (connected) setBanner({ error: false, text: CONNECTED_BANNER });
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
      <p id="stores-intro" className="text-sm text-gray-600">{STORES_INTRO}</p>
      {banner && <p id="stores-banner" data-error={banner.error ? '1' : '0'} className={`rounded-lg px-3.5 py-2.5 text-sm ${banner.error ? 'bg-danger-50 text-danger-600' : 'bg-emerald-50 text-emerald-700'}`}>{banner.text}</p>}

      <Section id="your-stores" title="Your stores" state={stores} lines={2}>
        {connections.length > 0 && <ul className="flex flex-col gap-3">{connections.map((c) => <StoreCard key={c.id} c={c} canEdit={canEdit} isOwner={isOwner} accounts={data.googleAccounts || []} metaAccounts={data.metaAccounts || []} organizationId={organizationId} />)}</ul>}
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
              <thead className="border-b border-gray-100 text-xs text-gray-500"><tr><th className="px-4 py-2 font-medium">Order</th><th className="px-4 py-2 font-medium">Amount</th><th className="px-4 py-2 font-medium">Placed</th><th className="px-4 py-2 font-medium">Meta</th><th className="px-4 py-2 font-medium">Google</th></tr></thead>
              <tbody className="divide-y divide-gray-100">
                {data.recentOrders.map((o) => { const st = orderStatus(o.metaStatus); return (
                  <tr key={o.id} data-order={o.id} data-meta={o.metaStatus}>
                    <td className="px-4 py-2 text-ink-900">{o.orderNumber || `#${o.id}`}</td>
                    <td className="px-4 py-2">{money(o.total, o.currency)}</td>
                    <td className="px-4 py-2 text-gray-500">{new Date(o.placedAt).toLocaleString()}</td>
                    <td className="px-4 py-2"><span className={`rounded-full px-2 py-0.5 text-xs font-medium ${TONE[st.tone]}`}>{st.label}</span>{o.metaNote && o.metaStatus !== 'sent' && <span className="mt-0.5 block text-xs text-gray-500">{o.metaNote}</span>}</td>
                    <td className="px-4 py-2" data-google-status={o.googleStatus}>{(() => { const gs = orderStatus(o.googleStatus, 'Google'); return <><span className={`rounded-full px-2 py-0.5 text-xs font-medium ${TONE[gs.tone]}`}>{gs.label}</span>{o.googleNote && o.googleStatus !== 'sent' && <span className="mt-0.5 block text-xs text-gray-500">{o.googleNote}</span>}</>; })()}</td>
                  </tr>
                ); })}
              </tbody>
            </table>
          </div>
        </Section>
      )}
      {isOwner && <PrivacyRequests organizationId={organizationId} />}
      <Section title="What is shared with Meta and Google">
        <div id="store-sharing" className="flex flex-col gap-3">
          <p className="text-xs text-gray-600">{PRIVACY_LINE}</p>
          <SharingDetails platform="meta" />
          <SharingDetails platform="google" />
          <p className="text-xs text-gray-500">More in our <Link href="/privacy-policy#store-reporting" className="font-medium text-primary-600 underline">privacy policy</Link>.</p>
        </div>
      </Section>
      {live.length > 0 && <p id="google-explainer" className="text-xs text-gray-500">{GOOGLE_EXPLAINER}</p>}
    </div>
  );
}
