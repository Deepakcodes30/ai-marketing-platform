import { useSelector } from 'react-redux';
import { useGetCreditsQuery, useGetCreditPricesQuery } from '../../store/api/creditsApi';
import { isCharging, costOf, costText, isShort, breakdownText } from '../../utils/creditCost';

// What the cost will be, in plain words, next to the button that spends it. Shows nothing when this business is not being charged, when the price is not known yet,
// or when the action is free. `steps` is a list of { action, units, label } for work that takes several steps; `action` + `units` is the one-step shorthand.
// A button's own text is never changed, so nothing else on the page moves when the price arrives.
export function useCreditCost({ action, units, steps }) {
  const organizationId = useSelector((state) => state.workspace.activeOrganizationId);
  const credits = useGetCreditsQuery(organizationId, { skip: !organizationId }).data;
  const charging = isCharging(credits);
  const prices = useGetCreditPricesQuery(organizationId, { skip: !organizationId || !charging }).data?.prices;
  if (!charging) return { cost: null, text: '', short: false, breakdown: '' };
  const cost = costOf(prices, steps || [{ action, units }]);
  const balance = Number.isFinite(credits.balance) ? credits.balance : null;
  return { cost, text: costText(cost, balance), short: isShort(cost, balance), breakdown: breakdownText(cost) };
}

// For a button that is only an icon: a function (action, units) -> 'Uses 8 credits' or '', to put in its title and aria-label.
export function useCostLookup() {
  const organizationId = useSelector((state) => state.workspace.activeOrganizationId);
  const credits = useGetCreditsQuery(organizationId, { skip: !organizationId }).data;
  const charging = isCharging(credits);
  const prices = useGetCreditPricesQuery(organizationId, { skip: !organizationId || !charging }).data?.prices;
  const balance = charging && Number.isFinite(credits.balance) ? credits.balance : null;
  return (action, units) => (charging ? costText(costOf(prices, [{ action, units }]), balance) : '');
}

export default function CreditCost({ action, units, steps, className = '', showBreakdown = false }) {
  const { text, short, breakdown } = useCreditCost({ action, units, steps });
  if (!text) return null;
  const key = action || (steps && steps[0] && steps[0].action) || '';
  return (
    <span data-credit-cost={key} className={`text-xs ${short ? 'text-amber-700' : 'text-gray-400'} ${className}`}>
      {text}{showBreakdown && breakdown ? ` (${breakdown})` : ''}
    </span>
  );
}
