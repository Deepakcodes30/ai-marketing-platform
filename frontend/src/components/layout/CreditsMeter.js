import { useSelector } from 'react-redux';
import { Coins } from 'lucide-react';
import { useGetCreditsQuery } from '../../store/api/creditsApi';
import { meterModel } from '../../utils/credits';

// How many credits are left. Shows nothing for a workspace where credits are off or only being measured, so nobody sees a number that means nothing yet.
const BAR = { ok: 'bg-primary-500', low: 'bg-amber-500', empty: 'bg-danger-500' };
const TEXT = { ok: 'text-ink-900', low: 'text-amber-700', empty: 'text-danger-700' };

export default function CreditsMeter({ className = '' }) {
  const organizationId = useSelector((state) => state.workspace.activeOrganizationId);
  // currentData, not data: while another workspace's balance loads, the previous workspace's number must not be shown
  const { currentData } = useGetCreditsQuery(organizationId, { skip: !organizationId, pollingInterval: 5 * 60 * 1000, refetchOnFocus: true });
  const m = meterModel(currentData);
  if (!m) return null;
  return (
    <div className={`rounded-lg border border-primary-100 bg-primary-50 px-3 py-2.5 ${className}`} data-testid="credits-meter">
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-xs font-medium text-gray-600"><Coins size={14} aria-hidden="true" />Credits</span>
        <span className={`text-sm font-semibold ${TEXT[m.level]}`} data-testid="credits-balance">{m.balance.toLocaleString('en-US')}</span>
      </div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-primary-100" role="progressbar" aria-label="Credits left" aria-valuemin={0} aria-valuemax={100} aria-valuenow={m.percent}>
        <div className={`h-full rounded-full ${BAR[m.level]}`} style={{ width: `${m.percent}%` }} />
      </div>
      <p className="mt-1.5 truncate text-[11px] text-gray-500">{[m.planName, m.caption].filter(Boolean).join(' · ')}</p>
    </div>
  );
}
