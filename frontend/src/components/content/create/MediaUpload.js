import { useMemo, useState } from 'react';
import { useGetCreativesQuery } from '../../../store/api/creativeApi';
import { useGetCarouselsQuery } from '../../../store/api/carouselApi';
import { useGetVideosQuery } from '../../../store/api/videoApi';
import { MEDIA_ACCEPT, MEDIA_MAX, isVideoFile, mediaProblem, usesOwnMedia, effectiveUse } from '../../../utils/createContent';

// Files chosen from the device, with ordered previews (order matters for a carousel) and move / remove. Nothing is checked here: the rules live in
// mediaProblem() and the problem is shown under the picker, so the same words appear wherever it is used.
export function MediaPicker({ files, setFiles, label, hint, id = 'media-input' }) {
  const urls = useMemo(() => files.map((f) => URL.createObjectURL(f)), [files]);
  const add = (e) => { const picked = Array.from(e.target.files || []); if (picked.length) setFiles([...files, ...picked].slice(0, MEDIA_MAX + 1)); e.target.value = ''; };
  const move = (i, d) => { const next = [...files]; const t = i + d; if (t < 0 || t >= next.length) return; [next[i], next[t]] = [next[t], next[i]]; setFiles(next); };
  const remove = (i) => setFiles(files.filter((_, k) => k !== i));
  return (
    <div>
      {label && <label htmlFor={id} className="mb-1 block text-sm font-medium text-gray-700">{label}</label>}
      {hint && <p className="mb-2 text-xs text-gray-400">{hint}</p>}
      <input id={id} type="file" accept={MEDIA_ACCEPT} multiple onChange={add} className="block w-full max-w-full text-sm text-gray-500 file:mr-3 file:rounded-lg file:border-0 file:bg-primary-50 file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-primary-700" />
      {files.length > 0 && (
        <ul className="mt-3 flex flex-wrap gap-3" data-media-list>
          {files.map((file, i) => (
            <li key={`${file.name}-${i}`} data-media-item className="relative rounded-lg bg-gray-50 p-2">
              <span className="absolute -left-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-primary-500 text-xs font-semibold text-white">{i + 1}</span>
              {isVideoFile(file)
                // eslint-disable-next-line jsx-a11y/media-has-caption
                ? <video src={urls[i]} className="h-20 w-20 rounded object-cover" muted />
                // eslint-disable-next-line @next/next/no-img-element
                : <img src={urls[i]} alt="" className="h-20 w-20 rounded object-cover" />}
              <div className="mt-1 flex justify-center gap-2">
                <button type="button" aria-label={`Move ${file.name} earlier`} onClick={() => move(i, -1)} disabled={i === 0} className="px-1 text-sm text-gray-400 hover:text-primary-600 disabled:opacity-20">‹</button>
                <button type="button" aria-label={`Remove ${file.name}`} onClick={() => remove(i)} className="px-1 text-sm text-danger-500 hover:underline">×</button>
                <button type="button" aria-label={`Move ${file.name} later`} onClick={() => move(i, 1)} disabled={i === files.length - 1} className="px-1 text-sm text-gray-400 hover:text-primary-600 disabled:opacity-20">›</button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// Picks something already made in this app (a Creative Studio image, a carousel, a video) instead of uploading it again.
export function ExistingMediaPicker({ organizationId, sourceType, setSourceType, sourceId, setSourceId }) {
  const { data: creativesData } = useGetCreativesQuery(organizationId, { skip: sourceType !== 'creative' });
  const { data: carouselsData } = useGetCarouselsQuery(organizationId, { skip: sourceType !== 'carousel' });
  const { data: videosData } = useGetVideosQuery(organizationId, { skip: sourceType !== 'video' });
  const items = sourceType === 'creative' ? (creativesData?.creatives || []).filter((c) => c.status === 'completed')
    : sourceType === 'carousel' ? (carouselsData?.carousels || []).filter((c) => c.status === 'completed')
      : sourceType === 'video' ? (videosData?.videos || []).filter((v) => v.status === 'completed') : [];
  const thumbnailFor = (item) => (sourceType === 'creative' ? item.imageUrl : sourceType === 'carousel' ? item.coverImageUrl : null);
  const labelFor = (item) => item.prompt || item.topic || `#${item.id}`;
  return (
    <div className="rounded-xl bg-gray-50 p-4" data-existing-media>
      <div className="flex flex-wrap gap-2">
        {['creative', 'carousel', 'video'].map((t) => (
          <button key={t} type="button" onClick={() => { setSourceType(t); setSourceId(''); }} className={`rounded-full px-3 py-1 text-xs font-medium capitalize transition ${sourceType === t ? 'bg-primary-500 text-white' : 'bg-white text-gray-500'}`}>{t}</button>
        ))}
      </div>
      {items.length === 0 ? <p className="mt-3 text-xs text-gray-400">No completed {sourceType}s yet.</p> : (
        <div className="mt-3 flex flex-wrap gap-2">
          {items.map((item) => (
            <button key={item.id} type="button" onClick={() => setSourceId(String(item.id))} className={`flex flex-col items-center gap-1 rounded-lg p-1.5 ${String(item.id) === String(sourceId) ? 'ring-2 ring-primary-500' : 'ring-1 ring-gray-200'}`}>
              {thumbnailFor(item)
                // eslint-disable-next-line @next/next/no-img-element
                ? <img src={thumbnailFor(item)} alt="" className="h-16 w-16 rounded object-cover" />
                : <div className="flex h-16 w-16 items-center justify-center rounded bg-gray-200 text-2xl">🎬</div>}
              <span className="max-w-[70px] truncate text-[10px] text-gray-500">{labelFor(item)}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

const COPY = {
  post: { title: 'Product photo or your own media (optional)', hint: 'Upload a product photo and the AI makes a new finished image from it. Or post your own image (up to 10) or one video as it is. Instagram needs one.' },
  carousel: { title: 'Product photo or your own images (optional)', hint: 'Upload a product photo and the AI designs the slides around it, or use your own 2–10 images as the slides, in this order.' },
  video: { title: 'Your own video (optional)', hint: 'Upload a video to use as it is. Leave it empty to have the AI make a slideshow video from a script.' },
};
const ROLE_OPTIONS = [['product_identity', 'Product photo'], ['model_identity', 'Model (adult)'], ['brand_style', 'Style reference'], ['scene', 'Scene'], ['layout', 'Layout']];
const USE = {
  post: [['reference', 'Make a new image from it', 'The AI keeps the product accurate and makes a finished image around it.'], ['asis', 'Post it as it is', 'Your upload is the image. Only the caption is written.']],
  carousel: [['reference', 'Design the slides around it', 'Up to 3 pictures. Say what each one is: product, model, style, scene or layout.'], ['asis', 'Use my images as the slides', 'Your images are the slides, in this order. Only the caption is written.']],
};

// The "upload media" part of the Create form, for all three kinds. For a post it can also be something already made in the app. For a post or a carousel, images are
// by default a REFERENCE (the AI makes the finished image or the slides around them); the person can switch to using them as they are.
export function MediaSection({ type, media, setMedia, source, setSource, organizationId, mediaUse = 'reference', setMediaUse = () => {}, roles = [], setRoles = () => {} }) {
  const [mode, setMode] = useState(source && source.id ? 'existing' : 'upload');
  const copy = COPY[type] || COPY.post;
  const problem = mediaProblem(type, media, mediaUse);
  const own = usesOwnMedia(type, media, mediaUse);
  const imagesOnly = media.length > 0 && media.every((f) => !isVideoFile(f));
  const showUse = (type === 'post' || type === 'carousel') && imagesOnly && (type === 'carousel' || mode === 'upload');
  const reference = effectiveUse(type, media, mediaUse) === 'reference';
  return (
    <fieldset id="media-section" data-media-type={type} className="mt-5 rounded-xl border border-gray-200 bg-white p-4">
      <legend className="px-1 text-sm font-medium text-gray-700">{copy.title}</legend>
      {type === 'post' && (
        <div className="mb-3 flex flex-wrap gap-2">
          {[['upload', 'Upload from this device'], ['existing', 'Use something already made']].map(([k, l]) => (
            <button key={k} type="button" aria-pressed={mode === k} onClick={() => { setMode(k); if (k === 'upload') setSource({ type: source.type, id: '' }); else setMedia([]); }} className={`rounded-full px-3 py-1.5 text-xs font-medium transition ${mode === k ? 'bg-primary-500 text-white' : 'bg-gray-100 text-gray-500 hover:bg-gray-200'}`}>{l}</button>
          ))}
        </div>
      )}
      {mode === 'upload' || type !== 'post'
        ? <MediaPicker files={media} setFiles={setMedia} hint={copy.hint} id={`media-${type}`} />
        : <ExistingMediaPicker organizationId={organizationId} sourceType={source.type} setSourceType={(t) => setSource({ type: t, id: '' })} sourceId={source.id} setSourceId={(id) => setSource({ type: source.type, id })} />}
      {showUse && (
        <div className="mt-3" role="radiogroup" aria-label="How to use your images" data-media-use>
          <p className="text-xs font-medium text-gray-500">How should these be used?</p>
          <div className="mt-1.5 flex flex-col gap-1.5 sm:flex-row">
            {(USE[type] || USE.post).map(([k, label, hint]) => (
              <button key={k} type="button" role="radio" aria-checked={mediaUse === k} onClick={() => setMediaUse(k)} className={`flex-1 rounded-lg border px-3 py-2 text-left text-sm transition ${mediaUse === k ? 'border-primary-300 bg-primary-50 text-primary-800' : 'border-gray-200 text-gray-600 hover:border-primary-200'}`}>
                <span className="block font-medium">{label}</span><span className="block text-xs text-gray-500">{hint}</span>
              </button>
            ))}
          </div>
        </div>
      )}
      {problem && <p role="alert" id="media-problem" className="mt-2 text-xs text-danger-500">{problem}</p>}
      {own && !problem && <p id="media-note" className="mt-2 text-xs text-gray-500">Your {type === 'carousel' ? 'images' : 'video'} will be used as they are. The AI writes the caption for them.</p>}
      {reference && !problem && type === 'carousel' && media.length > 0 && (
        <ul id="media-ref-roles" className="mt-2 space-y-1">
          {media.map((file, i) => (
            <li key={`${file.name}-${i}`} className="flex items-center gap-2 text-xs text-gray-600">
              <span className="max-w-[12rem] truncate">{file.name}</span>
              <select aria-label={`What ${file.name} is`} className="rounded border border-gray-300 px-1.5 py-1" value={roles[i] || 'product_identity'} onChange={(e) => setRoles(media.map((_, k) => (k === i ? e.target.value : roles[k] || 'product_identity')))}>
                {ROLE_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </li>
          ))}
        </ul>
      )}
    </fieldset>
  );
}
