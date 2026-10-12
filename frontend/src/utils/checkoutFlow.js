import { STEP_TEXT } from './billing';

// One purchase, start to finish, with every outside effect passed in so it can be tested without a browser or a server.
//   start()          -> asks the server to create the order        -> { paymentId, checkout, amounts, description }
//   open(started)    -> shows the payment window                   -> { orderId, paymentId, signature } | rejects { cancelled } | { failed, message }
//   confirm(paid)    -> asks the server to verify what was paid    -> { status }
//   wait(ms)         -> sleeps between confirmation checks
// The server decides the amount and whether the payment is real; this only walks the steps and reports them through onStep({ step, text, ... }).
// A payment the server has not finished applying yet ends as "pending" (not "failed"), so nobody is told to pay twice.
export const runCheckout = async ({ start, open, confirm, wait, onStep, ask = async () => false, tries = 4, delayMs = 2000 }) => {
  const say = (step, extra = {}) => onStep({ step, text: STEP_TEXT[step], ...extra });
  let started;
  say('creating');
  try {
    try { started = await start({}); } catch (e) {
      // Switching plan mid-term gives up the unused part of the current term. The server states the exact effect and waits for a yes before it creates any order.
      const d = (e && (e.data || e)) || {};
      if (d.code !== 'PLAN_CHANGE_NEEDS_CONFIRMATION') throw e;
      if (!(await ask(d.details || {}, typeof d.message === 'string' ? d.message : ''))) { say('cancelled'); return 'cancelled'; }
      started = await start({ acknowledgeForfeit: true });
    }
  } catch (e) { say('error', { text: errorText(e) }); return 'error'; }
  say('awaiting', { amounts: started.amounts, description: started.description });
  let paid;
  try { paid = await open(started); } catch (e) {
    if (e && e.cancelled) { say('cancelled'); return 'cancelled'; }
    say('failed', e && e.message ? { detail: e.message } : {});
    return 'failed';
  }
  say('confirming');
  let last = null;
  for (let i = 0; i < tries; i += 1) {
    try {
      last = await confirm(paid);
      if (last.status === 'paid') { say('success'); return 'success'; }
      if (last.status === 'failed' || last.status === 'mismatch') { say('failed'); return 'failed'; }
    } catch (e) {
      // A refused confirmation (bad signature, wrong business) is final; a network or server hiccup is worth another look.
      const status = e && e.status;
      if (status === 400 || status === 403 || status === 404 || status === 422) { say('failed', { text: errorText(e) }); return 'failed'; }
    }
    if (i < tries - 1) await wait(delayMs);
  }
  say('pending');
  return 'pending';
};

export const errorText = (e) => {
  const d = (e && (e.data || e)) || {};
  if (d.code === 'BILLING_PROFILE_REQUIRED') return 'Add your billing details first.';
  if (d.code === 'PAYMENTS_NOT_CONFIGURED' || d.code === 'SELLER_NOT_CONFIGURED') return 'Online payment is not open yet. Please contact us.';
  return typeof d.message === 'string' && d.message ? d.message : STEP_TEXT.error;
};
