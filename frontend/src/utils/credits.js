// Pure helpers for showing credits. Nothing here talks to the network.

export const INSUFFICIENT = 'INSUFFICIENT_CREDITS';

// A failed request is "out of credits" only when the server said so (402 + its code). Accepts an RTK Query error or an unwrapped one.
export const isInsufficientCredits = (error) => {
  if (!error) return false;
  const status = error.status;
  const data = error.data || error;
  return (status === 402 || data.statusCode === 402) && data.code === INSUFFICIENT;
};

export const creditDetails = (error) => {
  const d = (error && (error.data || error)) || {};
  const details = d.details || {};
  return { required: Number.isFinite(details.required) ? details.required : null, available: Number.isFinite(details.available) ? details.available : null, action: details.action || null };
};

export const formatDate = (iso) => {
  const d = new Date(iso || '');
  return Number.isNaN(d.getTime()) ? null : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
};

// 'ok' | 'low' (under a fifth left) | 'empty'
export const levelFor = (balance, allowance) => {
  if (!Number.isFinite(balance) || balance <= 0) return 'empty';
  if (Number.isFinite(allowance) && allowance > 0 && balance / allowance < 0.2) return 'low';
  return 'ok';
};

// What the meter shows, or null when it should show nothing (billing off for this workspace, still loading, or only being measured in the background).
export const meterModel = (credits) => {
  if (!credits || credits.enabled !== true || credits.mode !== 'enforce') return null;
  const balance = Number.isFinite(credits.balance) ? credits.balance : 0;
  const plan = credits.plan || null;
  const allowance = plan && Number.isFinite(plan.monthlyCredits) ? plan.monthlyCredits : null;
  const soonest = (credits.lots || []).map((l) => l.expiresAt).filter(Boolean).sort()[0] || null;
  const isTrial = !!plan && plan.billingPeriod === 'one_time';
  const dateText = formatDate(isTrial ? soonest : credits.nextReset);
  return {
    balance,
    allowance,
    level: levelFor(balance, allowance),
    percent: allowance ? Math.max(0, Math.min(100, Math.round((balance / allowance) * 100))) : (balance > 0 ? 100 : 0),
    planName: plan ? plan.name : null,
    caption: dateText ? (isTrial ? `Trial ends ${dateText}` : `Renews ${dateText}`) : null,
  };
};

export const noticeText = ({ required, available }, renewsOn) => {
  const need = required !== null ? `This needs ${required} credit${required === 1 ? '' : 's'}` : 'This needs more credits than you have';
  const have = available !== null ? ` and you have ${available}` : '';
  const when = renewsOn ? ` Your credits renew on ${renewsOn}.` : '';
  return `Not enough credits. ${need}${have}.${when}`;
};
