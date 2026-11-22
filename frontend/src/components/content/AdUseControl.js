// "Use in ads": whether a generated asset may go into a paid campaign, and the person's decision. Shown on image, carousel and video cards.
// Assets that pass their quality checks are ready on their own; this is where a person approves one that needs a look, or keeps one out.
import { useSelector } from 'react-redux';
import { useGetAdAssetsQuery, useSetAdAssetApprovalMutation } from '../../store/api/adAssetApi';
import { indexStatuses, statusFor, adChip, actionsFor } from '../../utils/adAssets';

const TONES = {
  ready: 'bg-green-50 text-green-700',
  hold: 'bg-amber-50 text-amber-700',
  blocked: 'bg-red-50 text-red-700',
  off: 'bg-gray-100 text-gray-600',
};

export default function AdUseControl({ assetType, assetId, compact = false }) {
  const organizationId = useSelector((state) => state.workspace.activeOrganizationId);
  const { data } = useGetAdAssetsQuery(organizationId, { skip: !organizationId });
  const [setApproval, { isLoading, error }] = useSetAdAssetApprovalMutation();
  const status = statusFor(indexStatuses(data && data.assets), assetType, assetId);
  const chip = adChip(status);
  if (!chip) return null;
  const actions = actionsFor(status);

  return (
    <div className="mt-2" data-ad-use={status.code} data-ad-asset={`${assetType}-${assetId}`}>
      <span data-ad-chip className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${TONES[chip.tone]}`} title={chip.hint || undefined}>{chip.label}</span>
      {!compact && chip.tone !== 'ready' && chip.hint && <p data-ad-hint className="mt-1 text-xs text-gray-500">{chip.hint}</p>}
      {actions.length > 0 && (
        <div className="mt-1 flex flex-wrap gap-3">
          {actions.map((a) => (
            <button
              key={a.id}
              type="button"
              data-ad-action={a.id}
              disabled={isLoading}
              onClick={() => setApproval({ organizationId, assetType, assetId, status: a.id })}
              className={`text-xs font-medium hover:underline disabled:opacity-50 ${a.id === 'approved' ? 'text-primary-600' : 'text-gray-500'}`}
            >
              {a.label}
            </button>
          ))}
        </div>
      )}
      {error && <p className="mt-1 text-xs text-danger-500">{(error.data && error.data.message) || 'Could not save that. Try again.'}</p>}
    </div>
  );
}
