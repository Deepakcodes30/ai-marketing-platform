import { useEffect, useState } from 'react';
import { imageProblem, IMAGE_TYPES } from '../../utils/productImages';

// One small picture slot: shows the current picture (saved address or a file just chosen), lets the person choose or remove it. Used for each variant.
export default function ImagePick({ url, file, onPick, onClear, onError, disabled, label = 'Picture', size = 'h-10 w-10' }) {
  const [preview, setPreview] = useState(null);
  useEffect(() => {
    if (!file) { setPreview(null); return undefined; }
    const u = URL.createObjectURL(file);
    setPreview(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);
  const shown = preview || url || '';

  const choose = (e) => {
    const f = e.target.files?.[0];
    e.target.value = ''; // the same file can be chosen again later
    if (!f) return;
    const problem = imageProblem(f);
    if (problem) { onError?.(problem); return; }
    onError?.('');
    onPick(f);
  };

  return (
    <div className="flex shrink-0 items-center gap-1">
      <label className={`relative flex ${size} cursor-pointer items-center justify-center overflow-hidden rounded-md border border-dashed border-gray-300 bg-white text-[10px] leading-tight text-gray-400 transition hover:border-primary-300 ${disabled ? 'pointer-events-none opacity-60' : ''}`} title={shown ? 'Change picture' : 'Add a picture for this variant'}>
        {shown ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={shown} alt={label} className="h-full w-full object-cover" />
        ) : (
          <span className="px-0.5 text-center">+ Photo</span>
        )}
        <input type="file" accept={IMAGE_TYPES.join(',')} onChange={choose} className="hidden" disabled={disabled} aria-label={`${label} - choose a file`} />
      </label>
      {shown && !disabled && (
        <button type="button" onClick={onClear} className="px-0.5 text-gray-400 hover:text-danger-500" aria-label={`Remove ${label.toLowerCase()}`}>
          ×
        </button>
      )}
    </div>
  );
}
