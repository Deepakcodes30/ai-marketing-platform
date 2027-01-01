import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { Check } from 'lucide-react';
import { useBulkCreateCaptionsMutation } from '../../../store/api/captionApi';
import { useCreateSocialPostFromCaptionMutation } from '../../../store/api/socialPostApi';
import { accountsFor, captionToSave, resultLink } from '../../../utils/createContent';
import { captionWithCta, editScene, removeScene, scriptReady } from '../../../utils/generated';
import Part from './Part';
import PublishCarousel from '../PublishCarousel';
import { carouselFromParts } from '../../../utils/carouselPublish';
import QualityBadge, { Notes, isBlocked } from '../QualityBadge';
import AssetReview from '../../common/AssetReview';
import CarouselAttention, { useSlideProblems } from '../../common/CarouselAttention';

function ResultAttention({ organizationId, carousel }) {
  return <CarouselAttention problems={useSlideProblems(organizationId, carousel)} />;
}

const errText = (e) => e?.data?.message || (e ? 'That did not go through. Try again.' : '');
const btn = 'rounded-lg bg-primary-500 px-3.5 py-2 text-sm font-medium text-white hover:bg-primary-600 disabled:opacity-50';
const linkBtn = 'text-sm font-medium text-primary-600 hover:underline';

// One generated caption with its parts: the hook it was written around (fixed), the caption and the CTA (both editable), then where it goes.
function PostOption({ caption, hookText, defaultCta, accounts, organizationId, meta, quality, media = [], source: pickedSource = null, image = null }) {
  const imageSource = image && image.status === 'done' && image.creative ? { type: 'creative', id: image.creative.id } : null; // the finished image made for this post
  const source = imageSource || pickedSource;
  const files = imageSource ? [] : media;
  const waiting = !!image && image.status === 'making';
  const matching = accountsFor(accounts, caption.platform);
  const [text, setText] = useState(caption.text || '');
  const [cta, setCta] = useState(defaultCta || '');
  const [accountId, setAccountId] = useState(matching[0] ? String(matching[0].id) : '');
  const [when, setWhen] = useState('');
  const [saved, setSaved] = useState(null);
  const [saveCaption, { isLoading: saving, error: saveError }] = useBulkCreateCaptionsMutation();
  const [makePost, { isLoading: posting, error: postError }] = useCreateSocialPostFromCaptionMutation();
  const busy = saving || posting;
  const key = `${caption.platform}`;

  const save = async () => {
    const res = await saveCaption({ organizationId, captions: [captionToSave({ ...caption, text: captionWithCta(text, cta) }, meta, { cta, generatedText: caption.text })] });
    const id = res.data?.captions?.[0]?.id;
    if (!id) return;
    if (!accountId) { setSaved('library'); return; }
    const post = await makePost({ organizationId, captionId: id, socialAccountId: Number(accountId), scheduledAt: when ? new Date(when).toISOString() : undefined, files, sourceType: source && source.id ? source.type : undefined, sourceId: source && source.id ? source.id : undefined });
    if (post.data) setSaved(when ? 'scheduled' : 'draft');
  };

  return (
    <li className="rounded-2xl bg-white p-5 shadow-sm" data-platform={caption.platform}>
      <div className="flex flex-wrap items-start gap-2"><span className="rounded-full bg-primary-50 px-2 py-0.5 text-xs font-medium capitalize text-primary-600">{caption.platform}</span>
        {quality && <QualityBadge status={quality.status} reasons={quality.reasons} />}</div>
      {hookText && <Part id={`${key}-hook`} label="Hook" hint="The opening line you picked"><p className="mt-1 rounded-lg bg-gray-50 px-3 py-2 text-sm text-gray-700">{hookText}</p></Part>}
      {(files.length > 0 || (source && source.id)) && <p data-with-media className="mt-2 text-xs text-gray-500">Posts with {imageSource ? 'the image above' : files.length > 0 ? `your ${files.length} uploaded ${files.length === 1 ? 'file' : 'files'}` : 'the content you picked'}.</p>}
      <Part id={`${key}-caption`} label="Caption" hint="Edit freely" value={text} onChange={setText} rows={5} max={3000} />
      {caption.hashtags?.length > 0 && <p className="mt-1 text-xs text-primary-600">{caption.hashtags.join(' ')}</p>}
      <Part id={`${key}-cta`} label="Call to action" hint="Added to the end if the caption does not already say it" value={cta} onChange={setCta} rows={1} max={200} />
      {saved ? (
        <p className="mt-4 flex items-center gap-1.5 text-sm text-emerald-700" role="status"><Check size={14} />
          {saved === 'library' ? 'Saved to your captions.' : saved === 'scheduled' ? 'Scheduled.' : 'Saved as a draft.'}{' '}
          {saved !== 'library' && <Link href={saved === 'scheduled' ? '/content/scheduled' : '/content/drafts'} className="font-medium underline">{saved === 'scheduled' ? 'See it in Scheduled' : 'Review it in Drafts'}</Link>}
        </p>
      ) : (
        <div className="mt-4 flex flex-wrap items-end gap-3">
          {matching.length > 0 ? (
            <>
              <label className="text-xs font-medium text-gray-500">Post to
                <select aria-label="Post to" value={accountId} onChange={(e) => setAccountId(e.target.value)} className="mt-1 block rounded-lg border border-gray-200 px-2.5 py-1.5 text-sm">{matching.map((a) => <option key={a.id} value={a.id}>{a.accountName || a.platform}</option>)}</select></label>
              <label className="text-xs font-medium text-gray-500">Schedule for (optional)
                <input aria-label="Schedule for" type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} className="mt-1 block rounded-lg border border-gray-200 px-2.5 py-1.5 text-sm" /></label>
            </>
          ) : <p className="text-xs text-gray-500">No connected {caption.platform} account. <Link href="/settings/accounts?view=social" className="font-medium text-primary-600 hover:underline">Connect one</Link> to post this; you can still keep the caption.</p>}
          <button type="button" disabled={busy || waiting || !text.trim()} onClick={save} className={btn}>{busy ? 'Saving…' : waiting ? 'Waiting for the image…' : matching.length > 0 ? (when ? 'Schedule' : 'Save as draft') : 'Save caption'}</button>
        </div>
      )}
      {(saveError || postError) && <p role="alert" className="mt-2 text-xs text-danger-500">{errText(saveError || postError)}</p>}
      {postError && !saveError && caption.platform === 'instagram' && files.length === 0 && !(source && source.id) && (
        <p className="mt-1 text-xs text-gray-500">Your caption is kept in <Link href="/content/library?type=captions" className="font-medium text-primary-600 hover:underline">Captions</Link>. Instagram needs an image or a video: add one under "Photos or video" in the form, then save again.</p>
      )}
    </li>
  );
}

// The finished image made for the post (or why there is none): shown above the captions so it is the first thing the person sees.
function PostImage({ image, organizationId, onRemake, onRemove }) {
  if (!image || image.status === 'idle') return null;
  if (image.status === 'making') return (
    <div id="post-image-result" data-image-status="making" role="status" className="mt-4 flex items-center gap-3 rounded-2xl bg-white p-4 shadow-sm">
      <div className="h-24 w-24 shrink-0 animate-pulse rounded-xl bg-gray-100" />
      <div><p className="text-sm font-medium text-ink-900">Making your image…</p><p className="mt-0.5 text-xs text-gray-500">The caption is ready below. The image can take a minute.</p></div>
    </div>
  );
  if (image.status === 'nophoto') return <p id="post-image-result" data-image-status="nophoto" className="mt-4 rounded-xl bg-gray-50 px-4 py-3 text-sm text-gray-600">No image was made: there is no product photo to build it from. Pick a product that has photos, or upload a product photo, then create the post again. <Link href="/settings?view=products" className="font-medium text-primary-600 hover:underline">Add product photos</Link></p>;
  if (image.status === 'removed') return <div id="post-image-result" data-image-status="removed" className="mt-4 rounded-xl bg-gray-50 px-4 py-3 text-sm text-gray-600">The image was removed, so this post will have only the caption. <button type="button" onClick={onRemake} className={linkBtn}>Make an image again</button></div>;
  if (image.status === 'failed') return <div id="post-image-result" data-image-status="failed" role="alert" className="mt-4 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900">{image.message}<button type="button" onClick={onRemake} className="ml-2 font-medium underline">Try the image again</button></div>;
  return (
    <div id="post-image-result" data-image-status="done" className="mt-4 flex flex-wrap items-start gap-4 rounded-2xl bg-white p-4 shadow-sm">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={image.creative.imageUrl} alt="The image made for your post" className="aspect-square w-full rounded-xl border border-gray-200 object-cover sm:h-48 sm:w-48" />
      <div className="min-w-0 flex-1 sm:min-w-[12rem]"><p className="text-sm font-medium text-ink-900">Your image</p><p className="mt-0.5 text-xs text-gray-500">Made from the photo you gave. It goes out with the post.</p>
        <AssetReview organizationId={organizationId} sourceType="creative" sourceId={image.creative.id} />
        {image.creative.quality && image.creative.quality.passed === false && <p className="mt-1 text-xs text-amber-700">Check this one before posting: it did not pass every automatic check.</p>}
        <div className="mt-3 flex flex-wrap gap-4"><button type="button" onClick={onRemake} className={linkBtn}>Make a different image</button><button type="button" onClick={onRemove} className="text-sm font-medium text-gray-500 hover:underline">Remove image</button></div></div>
    </div>
  );
}

export function PostGenerated({ captions, hookText, defaultCta, accounts, organizationId, meta, quality, notes, onAgain, onEdit, onHook, media = [], source = null, image = null, onRemakeImage = () => {}, onRemoveImage = () => {} }) {
  return (
    <section aria-label="Generated content">
      <h2 className="font-display text-lg font-semibold text-ink-900">Your post</h2>
      <p className="mt-1 text-sm text-gray-500">Edit any part. Nothing is posted until you approve it.</p>
      <PostImage organizationId={organizationId} image={image} onRemake={onRemakeImage} onRemove={onRemoveImage} />
      <Notes notes={notes} />
      {quality && isBlocked(quality.status) && <p role="alert" id="blocked-note" className="mt-3 rounded-lg bg-danger-50 px-3 py-2 text-sm text-danger-600">This copy states something the business has not confirmed. Remove it, or change the brief to include it, before you approve it.</p>}
      {captions.length === 0 ? <p className="mt-4 text-sm text-gray-500">The AI did not return any captions. Try a different hook or change the brief.</p>
        : <ul className="mt-4 flex flex-col gap-4" id="results">{captions.map((c, i) => <PostOption key={`${i}-${c.platform}`} caption={c} hookText={hookText} defaultCta={defaultCta} accounts={accounts} organizationId={organizationId} meta={meta} quality={quality} media={media} source={source} image={image} />)}</ul>}
      <div className="mt-5 flex flex-wrap gap-4">{onHook && <button type="button" onClick={onHook} className={linkBtn}>Pick a different hook</button>}<button type="button" onClick={onEdit} className={linkBtn}>Change the brief</button><button type="button" onClick={onAgain} className={linkBtn}>Create something else</button></div>
    </section>
  );
}

// A generated script, shown as the parts of a video: Hook, Script (what is said), Scene plan (what is shown and for how long), CTA. All editable; the video is made from the edited version.
export function VideoGenerated({ parts, setParts, busy, error, notes, review, onMake, onAgain, onEdit }) {
  const set = (patch) => setParts({ ...parts, ...patch });
  return (
    <section aria-label="Generated content" className="rounded-2xl bg-white p-6 shadow-sm">
      <h2 className="font-display text-lg font-semibold text-ink-900">Your video script</h2>
      <p className="mt-1 text-sm text-gray-500">Edit any part, then make the video from it. {parts.estimatedLength && `About ${parts.estimatedLength}.`}</p>
      <Notes notes={notes} />
      {review && review.status !== 'passed' && <div id="script-review" className="mt-3"><QualityBadge status={review.status} reasons={review.reasons} /></div>}
      <Part id="hook" label="Hook" hint="The opening line" value={parts.hook} onChange={(v) => set({ hook: v })} rows={2} max={500} />
      <Part id="script" label="Script" hint="What is said, scene by scene">
        <ol className="mt-1 flex flex-col gap-2" id="script-lines">{parts.scenes.map((s, i) => (
          <li key={i} className="flex items-start gap-2"><span className="mt-2 w-5 shrink-0 text-xs text-gray-400">{i + 1}</span>
            <textarea aria-label={`Script line ${i + 1}`} rows={2} value={s.voiceover} maxLength={500} onChange={(e) => set({ scenes: editScene(parts.scenes, i, { voiceover: e.target.value }) })} className="block w-full rounded-lg border border-gray-200 px-3 py-2 text-sm text-ink-900 outline-none focus:ring-2 focus:ring-primary-400" /></li>
        ))}</ol>
      </Part>
      <Part id="scenes" label="Scene plan" hint="What is shown, and for how long">
        <ol className="mt-1 flex flex-col gap-2" id="scene-plan">{parts.scenes.map((s, i) => (
          <li key={i} className="flex items-start gap-2"><span className="mt-2 w-5 shrink-0 text-xs text-gray-400">{i + 1}</span>
            <textarea aria-label={`Scene ${i + 1} visual`} rows={2} value={s.visual} maxLength={500} onChange={(e) => set({ scenes: editScene(parts.scenes, i, { visual: e.target.value }) })} className="block min-w-0 flex-1 rounded-lg border border-gray-200 px-3 py-2 text-sm text-ink-900 outline-none focus:ring-2 focus:ring-primary-400" />
            <input aria-label={`Scene ${i + 1} duration`} value={s.duration} maxLength={50} onChange={(e) => set({ scenes: editScene(parts.scenes, i, { duration: e.target.value }) })} className="w-20 shrink-0 rounded-lg border border-gray-200 px-2 py-2 text-sm" />
            <button type="button" aria-label={`Remove scene ${i + 1}`} onClick={() => set({ scenes: removeScene(parts.scenes, i) })} className="mt-1.5 shrink-0 text-xs text-gray-400 hover:text-danger-500">Remove</button></li>
        ))}</ol>
      </Part>
      <Part id="cta" label="Call to action" hint="How it ends" value={parts.cta} onChange={(v) => set({ cta: v })} rows={1} max={200} />
      {error && <p role="alert" className="mt-4 text-sm text-danger-500">{error}</p>}
      <div className="mt-5 flex flex-wrap items-center gap-4">
        <button type="button" disabled={busy || !scriptReady(parts)} onClick={onMake} className={btn}>{busy ? 'Making the video…' : 'Make the video'}</button>
        <button type="button" onClick={onEdit} className={linkBtn}>Change the brief</button><button type="button" onClick={onAgain} className={linkBtn}>Create something else</button>
      </div>
      <p className="mt-3 text-xs text-gray-400">Videos are slideshow-style, not photorealistic footage.</p>
    </section>
  );
}

// A finished carousel: its parts, plus a caption to go with it. The slides are designed images, so their wording is shown rather than edited.
export function CarouselGenerated({ parts, caption, captionError, captionQuality, notes, organizationId, meta, onAgain, onEdit }) {
  const [text, setText] = useState(caption?.text || '');
  const tags = (caption?.hashtags || []).join(' ');
  const [saveCaption, { isLoading: saving, isSuccess: saved, error: saveError }] = useBulkCreateCaptionsMutation();
  const link = resultLink('carousel');
  const router = useRouter();
  // "Open the carousel": take the person to it in the list. On the Carousels screen already, that is a scroll to its card (a link to the page you are on does nothing).
  const openCarousel = () => {
    const el = typeof document !== 'undefined' && parts.id ? document.getElementById(`carousel-${parts.id}`) : null;
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      el.classList.add('ring-2', 'ring-primary-300'); setTimeout(() => el.classList.remove('ring-2', 'ring-primary-300'), 2500);
    } else router.push(`/content/library?type=carousels${parts.id ? `#carousel-${parts.id}` : ''}`);
  };
  return (
    <section aria-label="Generated content" className="rounded-2xl bg-white p-6 shadow-sm">
      <p className="flex items-center gap-1.5 font-display text-lg font-semibold text-ink-900" role="status"><Check size={18} className="text-emerald-600" />Your carousel is ready.</p>
      {parts.images && parts.images.length > 0 && (
        <Part id="slide-images" label="Your slides" hint={`${parts.images.length} designed images, in posting order`}>
          <ol id="carousel-images" className="mt-2 flex gap-3 overflow-x-auto pb-2">{parts.images.map((url, i) => (
            <li key={url} data-slide-image className="shrink-0">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={url} alt={`Slide ${i + 1}`} className="h-40 w-40 rounded-xl border border-gray-200 object-cover sm:h-48 sm:w-48" />
              <span className="mt-1 block text-center text-[11px] text-gray-400">{i === 0 ? 'Cover' : i === parts.images.length - 1 ? 'Call to action' : `Slide ${i + 1}`}</span>
            </li>
          ))}</ol>
        </Part>
      )}
      <Part id="hook" label="Hook" hint="The cover slide"><p className="mt-1 rounded-lg bg-gray-50 px-3 py-2 text-sm text-gray-700">{parts.hook || 'No cover text.'}{parts.hookSubtext ? <span className="block text-xs text-gray-500">{parts.hookSubtext}</span> : null}</p></Part>
      <Part id="slides" label="Slide structure" hint="Designed images - reword by creating it again">
        <ol className="mt-1 flex flex-col gap-1.5" id="slide-list">{parts.slides.map((s) => (
          <li key={s.n} className="rounded-lg bg-gray-50 px-3 py-2 text-sm"><span className="text-xs uppercase tracking-wide text-gray-400">Slide {s.n}{s.role ? ` · ${s.role}` : ''}</span><span className="block text-ink-900">{s.headline}</span>{s.body && <span className="block text-xs text-gray-500">{s.body}</span>}</li>
        ))}</ol>
      </Part>
      <Part id="cta" label="Call to action" hint="The last slide"><p className="mt-1 rounded-lg bg-gray-50 px-3 py-2 text-sm text-gray-700">{parts.cta || 'No call to action.'}</p></Part>
      {captionError ? <p className="mt-4 text-sm text-gray-500">A caption could not be written this time. You can write one when you post it.</p> : (
        <>
          <Part id="caption" label="Caption" hint="Edit freely" value={text} onChange={setText} rows={4} max={3000} />
          {captionQuality && <div className="mt-1"><QualityBadge status={captionQuality.status} reasons={captionQuality.reasons} /></div>}
        </>
      )}
      <Notes notes={notes} />
      {parts.warnings.length > 0 && <ul className="mt-4 list-disc pl-5 text-xs text-amber-700" id="warnings">{parts.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>}
      {saveError && <p role="alert" className="mt-2 text-xs text-danger-500">{errText(saveError)}</p>}
      {parts.id && <ResultAttention organizationId={organizationId} carousel={parts} />}
      {parts.id && <AssetReview organizationId={organizationId} sourceType="carousel" sourceId={parts.id} />}
      {parts.id && parts.images.length > 0 && <PublishCarousel key={parts.id} carousel={carouselFromParts(parts)} organizationId={organizationId} caption={text} onCaptionChange={setText} hideCaption={!captionError} hashtags={tags} idPrefix="made" />}
      <div className="mt-5 flex flex-wrap items-center gap-4">
        <button type="button" data-open-carousel onClick={openCarousel} className={btn}>{link.label}</button>
        {!captionError && (saved ? <span className="text-sm text-emerald-700" role="status">Caption saved to your captions.</span> : <button type="button" disabled={saving || !text.trim()} onClick={() => saveCaption({ organizationId, captions: [{ platform: caption.platform, text, hashtags: caption.hashtags || [], topic: meta.topic, pillarName: meta.pillarName || undefined }] })} className={linkBtn}>{saving ? 'Saving…' : 'Save caption'}</button>)}
        <button type="button" onClick={onEdit} className={linkBtn}>Change the brief</button><button type="button" onClick={onAgain} className={linkBtn}>Create something else</button>
      </div>
    </section>
  );
}

// Shown once a video has been handed to the video generator. A video made on the spot is finished: it is shown, with the panel to post it. One still being made says so.
export function MadeCard({ type, video = null, organizationId, onAgain, onEdit }) {
  const link = resultLink(type);
  const router = useRouter();
  const done = !!video && video.status === 'completed' && !!video.videoUrl;
  // "Open the video": on the Videos screen already, that is a scroll to its card (a link to the page you are on does nothing)
  const openVideo = () => {
    const el = typeof document !== 'undefined' && video && video.id ? document.getElementById(`video-${video.id}`) : null;
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      el.classList.add('ring-2', 'ring-primary-300'); setTimeout(() => el.classList.remove('ring-2', 'ring-primary-300'), 2500);
    } else router.push(`${link.href}${video && video.id ? `#video-${video.id}` : ''}`);
  };
  return (
    <section aria-label="Created" className="rounded-2xl bg-white p-6 shadow-sm">
      <p className="flex items-center gap-1.5 font-display text-lg font-semibold text-ink-900" role="status"><Check size={18} className="text-emerald-600" />{done ? 'Your video is ready.' : 'Your video is being made.'}</p>
      {done ? (
        // eslint-disable-next-line jsx-a11y/media-has-caption
        <video data-made-video src={video.videoUrl} controls className="mt-3 w-full max-w-md rounded-xl bg-black" />
      ) : <p className="mt-1 text-sm text-gray-500">It can take a few minutes. It will appear in Videos when it is done.</p>}
      {done && video.id && <PublishCarousel key={video.id} kind="video" video={video} organizationId={organizationId} idPrefix="made-video" />}
      <div className="mt-4 flex flex-wrap items-center gap-4">
        <button type="button" data-open-video onClick={openVideo} className={btn}>{link.label}</button>
        <button type="button" onClick={onEdit} className={linkBtn}>Change the brief</button>
        <button type="button" onClick={onAgain} className={linkBtn}>Create something else</button>
      </div>
    </section>
  );
}
