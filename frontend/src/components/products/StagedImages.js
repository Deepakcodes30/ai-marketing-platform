import { useEffect, useState } from 'react';
import { imageProblem, IMAGE_TYPES, MAX_PRODUCT_IMAGES } from '../../utils/productImages';

// Pictures chosen while ADDING a product: shown right away, uploaded when the product is created.
export default function StagedImages({ files, onChange, max = MAX_PRODUCT_IMAGES }) {
  const [problem, setProblem] = useState('');
  const [previews, setPreviews] = useState([]);
  useEffect(() => {
    const urls = files.map((f) => URL.createObjectURL(f));
    setPreviews(urls);
    return () => urls.forEach((u) => URL.revokeObjectURL(u));
  }, [files]);

  const choose = (e) => {
    const picked = Array.from(e.target.files || []);
    e.target.value = '';
    const bad = picked.map(imageProblem).find(Boolean);
    setProblem(bad || (files.length + picked.length > max ? `A product can have at most ${max} pictures.` : ''));
    if (bad) return;
    onChange([...files, ...picked].slice(0, max));
  };

  return (
    <div className="flex flex-col gap-1.5">
      <label className="text-sm font-medium text-gray-700">Product pictures</label>
      <div className="flex flex-wrap gap-3">
        {previews.map((src, i) => (
          <div key={src} className="group relative h-20 w-20 overflow-hidden rounded-lg border border-gray-200" data-testid="staged-image">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={src} alt={`Product picture ${i + 1}`} className="h-full w-full object-cover" />
            <button type="button" onClick={() => onChange(files.filter((_, j) => j !== i))} className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-black/60 text-xs text-white" aria-label="Remove picture">×</button>
          </div>
        ))}
        {files.length < max && (
          <label className="flex h-20 w-20 cursor-pointer items-center justify-center rounded-lg border border-dashed border-gray-300 text-xs text-gray-400 transition hover:border-primary-300">
            + Add
            <input type="file" multiple accept={IMAGE_TYPES.join(',')} onChange={choose} className="hidden" aria-label="Add product pictures" />
          </label>
        )}
      </div>
      <p className="text-xs text-gray-400">{files.length}/{max} pictures. Add a picture for each variant below.</p>
      {problem && <p role="alert" className="text-xs text-danger-600">{problem}</p>}
    </div>
  );
}
