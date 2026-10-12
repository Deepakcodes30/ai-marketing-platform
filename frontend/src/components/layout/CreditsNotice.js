import { useDispatch, useSelector } from 'react-redux';
import { X } from 'lucide-react';
import { useGetCreditsQuery } from '../../store/api/creditsApi';
import { dismissCreditsNotice } from '../../store/slices/creditsSlice';
import { formatDate, noticeText } from '../../utils/credits';

// Shown when the server refused an action for lack of credits. Says what was needed, what there is, and when credits renew - not just "something went wrong".
export default function CreditsNotice() {
  const dispatch = useDispatch();
  const organizationId = useSelector((state) => state.workspace.activeOrganizationId);
  const notice = useSelector((state) => state.credits.notice);
  const { currentData } = useGetCreditsQuery(organizationId, { skip: !organizationId || !notice });
  if (!notice || notice.organizationId !== organizationId) return null;
  const renews = formatDate(currentData && currentData.nextReset);
  return (
    <div role="alert" className="mb-4 flex items-start justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-3 text-sm text-amber-800" data-testid="credits-notice">
      <p>{noticeText(notice, renews)}</p>
      <button type="button" onClick={() => dispatch(dismissCreditsNotice())} aria-label="Dismiss" className="shrink-0 rounded p-1 hover:bg-amber-100"><X size={14} /></button>
    </div>
  );
}
