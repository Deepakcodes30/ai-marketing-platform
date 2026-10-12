import { useCallback, useEffect, useRef, useState } from 'react';
import { useSelector } from 'react-redux';
import SettingsPage from '../../components/settings/SettingsPage';
import Section from '../../components/home/Section';
import BillingDetails from '../../components/billing/BillingDetails';
import Offers from '../../components/billing/Offers';
import { Payments, CreditActivity } from '../../components/billing/History';
import { useGetOrganizationQuery } from '../../store/api/organizationApi';
import { useGetBillingQuery, useStartCheckoutMutation, useConfirmCheckoutMutation } from '../../store/api/billingApi';
import { useGetCreditsQuery } from '../../store/api/creditsApi';
import { buyBlock, formatInr } from '../../utils/billing';
import { runCheckout } from '../../utils/checkoutFlow';
import { openCheckout } from '../../utils/razorpay';
import { formatDate } from '../../utils/credits';

const BUSY = ['creating', 'awaiting', 'confirming'];
const TONE = { success: 'border-success-200 bg-success-50 text-success-700', pending: 'border-amber-200 bg-amber-50 text-amber-800', failed: 'border-danger-200 bg-danger-50 text-danger-700', error: 'border-danger-200 bg-danger-50 text-danger-700', cancelled: 'border-gray-200 bg-gray-50 text-gray-600' };

// Plan, credits, billing details, buying, payments and invoices for the active business. Everything shown comes from the server; the browser only
// opens the payment window for an order the server created and passes the result back for the server to verify.
export default function BillingSettingsPage() {
  const organizationId = useSelector((state) => state.workspace.activeOrganizationId);
  const user = useSelector((state) => state.auth.user);
  const org = useGetOrganizationQuery(organizationId, { skip: !organizationId });
  const organization = org.data && org.data.organization;
  const billing = useGetBillingQuery(organizationId, { skip: !organizationId });
  const credits = useGetCreditsQuery(organizationId, { skip: !organizationId });
  const [startCheckout] = useStartCheckoutMutation();
  const [confirmCheckout] = useConfirmCheckoutMutation();
  const [status, setStatus] = useState(null);
  const alive = useRef(true);
  const forOrg = useRef(organizationId);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  // A purchase message belongs to the business it was made for.
  useEffect(() => { forOrg.current = organizationId; setStatus(null); }, [organizationId]);

  // A reply without a catalogue is not a billing overview (an old or broken server); treat it as not loaded rather than crash on it.
  const raw = billing.currentData;
  const b = raw && raw.catalog ? { ...raw, catalog: { gstPercent: 18, months: [], plans: [], packs: [], ...raw.catalog }, payments: Array.isArray(raw.payments) ? raw.payments : [] } : undefined;
  const view = { isLoading: billing.isLoading, isError: (billing.isError || (billing.isSuccess && !b)) && !billing.isLoading, refetch: billing.refetch };
  const role = organization && organization.role;
  const block = buyBlock({ billing: b, role });
  const busy = !!status && BUSY.includes(status.step);

  const buy = useCallback(async (item) => {
    const orgAtStart = organizationId;
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    await runCheckout({
      start: (extra) => startCheckout({ organizationId: orgAtStart, ...item, ...extra }).unwrap(),
      ask: async (d, message) => (typeof window !== 'undefined' && window.confirm(message || 'Switching plans starts a new term today and the unused part of your current term is not carried over. Continue?')),
      open: (started) => openCheckout({ checkout: started.checkout, description: started.description, prefill: { email: (b && b.profile && b.profile.email) || (user && user.email) || undefined, name: (b && b.profile && b.profile.legalName) || undefined } }),
      confirm: (paid) => confirmCheckout({ organizationId: orgAtStart, ...paid }).unwrap(),
      wait,
      onStep: (s) => { if (alive.current && forOrg.current === orgAtStart) setStatus(s); },
    });
  }, [organizationId, startCheckout, confirmCheckout, b, user]);

  // A payment the server is still applying: look again by itself for a while, so the person is not left refreshing.
  useEffect(() => {
    if (!status || status.step !== 'pending') return undefined;
    const t = setInterval(() => billing.refetch(), 15000);
    return () => clearInterval(t);
  }, [status, billing]);

  const paidThrough = b && b.subscription && b.subscription.status === 'active' ? formatDate(b.subscription.paidThrough) : null;
  const balance = credits.currentData && credits.currentData.enabled ? credits.currentData : null;
  return (
    <SettingsPage title="Billing" intro="Your plan, credits, billing details and invoices.">
      <div className="flex flex-col gap-8">
        {status && (
          <div role="status" id="checkout-status" data-step={status.step} className={`rounded-lg border px-3.5 py-3 text-sm ${TONE[status.step] || TONE.cancelled}`}>
            {status.text}{status.detail ? ` (${status.detail})` : ''}
            {status.step === 'awaiting' && status.amounts ? <span className="block text-xs opacity-80">Amount: {formatInr(status.amounts.totalPaise)} including GST.</span> : null}
          </div>
        )}
        <Section id="plan" title="Plan and credits" state={view} lines={2}>
          {b && (
            <div id="plan-detail">
              <p className="text-sm font-medium text-ink-900">{b.plan ? b.plan.name : 'No plan'}</p>
              {paidThrough && <p className="mt-0.5 text-sm text-gray-500" id="paid-through">Paid until {paidThrough}.</p>}
              {balance && <p className="mt-0.5 text-sm text-gray-500" id="credit-balance">{Number(balance.balance || 0).toLocaleString('en-IN')} credits left{balance.nextReset ? `, monthly credits renew on ${formatDate(balance.nextReset)}` : ''}.</p>}
            </div>
          )}
        </Section>
        <Section id="buy" title="Plans and credits" state={view} lines={3}>
          {b && (
            <div>
              {block && <p id="buy-block" data-block={block.code} className="mb-3 rounded-lg border border-gray-100 bg-gray-50 px-3.5 py-3 text-sm text-gray-600">{block.text}</p>}
              {b.catalog.plans.length === 0 && b.catalog.packs.length === 0
                ? <p className="text-sm text-gray-400">Nothing is on sale yet.</p>
                : <Offers catalog={b.catalog} currentPlanSlug={b.plan && b.plan.slug} profile={b.profile} sellerStateCode={b.sellerStateCode} blocked={block} busy={busy} onBuy={buy} />}
            </div>
          )}
        </Section>
        <Section id="details" title="Billing details" state={view} lines={3}>
          {b && <BillingDetails key={organizationId} organizationId={organizationId} profile={b.profile} canEdit={role === 'owner'} defaultEmail={(user && user.email) || ''} />}
        </Section>
        <Section id="payments-section" title="Payments and invoices" state={view} lines={3}>
          {b && <Payments organizationId={organizationId} payments={b.payments || []} catalog={b.catalog} />}
        </Section>
        <section id="activity-section" aria-labelledby="activity-title">
          <h2 id="activity-title" className="mb-3 font-display text-base font-semibold text-ink-900">Credit activity</h2>
          {organizationId && <CreditActivity key={organizationId} organizationId={organizationId} />}
        </section>
      </div>
    </SettingsPage>
  );
}
