import { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/router';
import Link from 'next/link';
import { useSelector } from 'react-redux';
import DetailsStep from './DetailsStep';
import HookStep from './HookStep';
import { PostGenerated, VideoGenerated, CarouselGenerated, MadeCard } from './Results';
import { useGenerateHooksMutation, useBulkCreateHooksMutation } from '../../../store/api/hookApi';
import { useGenerateCaptionsMutation } from '../../../store/api/captionApi';
import { useGenerateScriptMutation, useCreateScriptMutation } from '../../../store/api/scriptApi';
import StoryboardStep from './StoryboardStep';
import { useGenerateCarouselMutation, usePreviewStoryboardMutation } from '../../../store/api/carouselApi';
import { useGenerateCreativeMutation, useRegenerateCreativeMutation } from '../../../store/api/creativeApi';
import { useGenerateVideoMutation } from '../../../store/api/videoApi';
import { useGetPersonasQuery } from '../../../store/api/personaApi';
import { useGetContentPillarsQuery } from '../../../store/api/contentPillarApi';
import { useGetProductsQuery } from '../../../store/api/productApi';
import { useGetSocialAccountsQuery } from '../../../store/api/socialAccountApi';
import { defaultPlatforms, requestFor, captionsRequest, carouselCaptionRequest, ownMediaCaptionsRequest, usesOwnMedia, videoFields, subjectOf, postImagePlan, postImageFields, referenceFilesFor, effectiveUse } from '../../../utils/createContent';
import { hookOptions, hookToSave, scriptParts, scriptToSave, carouselParts } from '../../../utils/generated';
import { ideaToForm, takeStoredIdea } from '../../../utils/ideas';
import { prefillFromQuery, hasPrefillQuery, withoutPrefill, startedFromList } from '../../../utils/createFrom';

const BLANK = { backdrop: 'auto', useProductPhoto: true, type: '', goal: '', promo: '', personaId: '', tone: '', cta: '', hookStyle: '', pillarId: '', productId: '', opportunityId: '', direction: '', archetype: '', scriptType: 'reels', voiceover: false, platforms: [], mediaUse: 'reference', makeImage: true };
const msg = (res, fallback) => res.error?.data?.message || fallback;

// The Create content form for ONE kind of content (a post, a carousel or a video): what and why, the optional extras under "Advanced settings", the person's own media,
// then an editable "Generated content" made from the existing generators. It is the body of the Library's Posts, Carousels and Videos tabs, so the kind never changes
// while it is on screen (to make another kind, the person opens that tab).
export default function CreateFlow({ type }) {
  const organizationId = useSelector((state) => state.workspace.activeOrganizationId);
  const skip = { skip: !organizationId };
  const personasQuery = useGetPersonasQuery(organizationId, skip);
  const personas = personasQuery.data?.personas || [];
  const pillarsQuery = useGetContentPillarsQuery(organizationId, skip);
  const productsQuery = useGetProductsQuery(organizationId, skip);
  const pillars = pillarsQuery.data?.pillars || [];
  const products = productsQuery.data?.products || [];
  const settled = (q) => q.isSuccess || q.isError;
  const accountsQuery = useGetSocialAccountsQuery(organizationId, skip);
  const accounts = accountsQuery.data?.accounts || [];
  const router = useRouter();
  const started = useRef(false);

  const [form, setForm] = useState({ ...BLANK, type });
  const [step, setStep] = useState('details');
  const [error, setError] = useState('');
  const [media, setMedia] = useState([]);
  const [source, setSource] = useState({ type: 'creative', id: '' });
  const [music, setMusic] = useState(null);
  const [image, setImage] = useState({ status: 'idle', creative: null, message: '' }); // the finished image made for a post
  const imageRun = useRef(0); // a newer run makes an older one's answer stale
  const [genCreative] = useGenerateCreativeMutation();
  const [regenCreative] = useRegenerateCreativeMutation();
  const [sent, setSent] = useState({ media: [], source: null, mediaUse: 'reference' }); // what the result was made with, kept while the person keeps editing the form
  const [hooks, setHooks] = useState([]);
  const [hookText, setHookText] = useState('');
  const [captions, setCaptions] = useState([]);
  const [idea, setIdea] = useState(null);
  const [startedFrom, setStartedFrom] = useState([]); // what a product / audience / pillar link started this form with, named
  const [scriptReview, setScriptReview] = useState(null);
  const [quality, setQuality] = useState(null);
  const [notes, setNotes] = useState([]);
  const [script, setScript] = useState(null);
  const [madeVideo, setMadeVideo] = useState(null); // the video the last "Make the video" produced
  const [carousel, setCarousel] = useState(null);
  const [carouselCaption, setCarouselCaption] = useState({ caption: null, failed: false, quality: null });
  const [genHooks, h] = useGenerateHooksMutation();
  const [saveHooks, sh] = useBulkCreateHooksMutation();
  const [genCaptions, c] = useGenerateCaptionsMutation();
  const [genScript, sc] = useGenerateScriptMutation();
  const [saveScript, ss] = useCreateScriptMutation();
  const [genCarousel, k] = useGenerateCarouselMutation();
  const [planStoryboard, sb] = usePreviewStoryboardMutation();
  const [storyboard, setStoryboard] = useState(null);
  const [genVideo, v] = useGenerateVideoMutation();

  // Once the connected accounts are known, a post starts with the right platforms. An idea picked on the Create content page arrives with the person
  // (kept for one trip), and fills the form in.
  useEffect(() => {
    if (started.current || !router.isReady || !organizationId || !settled(accountsQuery) || !settled(productsQuery) || !settled(pillarsQuery) || !settled(personasQuery)) return; // an idea is matched to products and pillars by name, so they are known first
    started.current = true;
    const platforms = defaultPlatforms(accounts);
    const stored = takeStoredIdea(type);
    // A link from a product, an audience or a pillar ("Create a post for this product") starts the form with that choice made. An idea picked first wins.
    const asked = !stored && hasPrefillQuery(router.query) ? prefillFromQuery(router.query, { products, personas, pillars }) : null;
    if (hasPrefillQuery(router.query)) router.replace({ pathname: router.pathname, query: withoutPrefill(router.query) }, undefined, { shallow: true }); // so a reload does not apply it again
    if (stored) { setIdea(stored); setForm({ ...BLANK, ...ideaToForm(stored, { products, pillars, defaultPlatforms: platforms }), type }); } else if (asked) {
      const product = products.find((x) => String(x.id) === asked.productId); const persona = personas.find((x) => String(x.id) === asked.personaId); const pillar = pillars.find((x) => String(x.id) === asked.pillarId);
      setStartedFrom(startedFromList({ product, persona, pillar }));
      setForm({ ...BLANK, ...asked, ...(product ? { promo: product.name } : {}), type, platforms: type === 'post' ? platforms : [] });
    } else setForm((f) => ({ ...f, platforms: type === 'post' ? platforms : [] }));
  }, [router.isReady, organizationId, accountsQuery.status, productsQuery.status, pillarsQuery.status, personasQuery.status]); // eslint-disable-line react-hooks/exhaustive-deps
  const busy = h.isLoading || sc.isLoading || k.isLoading || c.isLoading || sb.isLoading;

  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const clearIdea = () => { setIdea(null); set({ opportunityId: '' }); };
  const restart = () => { imageRun.current += 1; setImage({ status: 'idle', creative: null, message: '' }); setIdea(null); setScriptReview(null); setForm({ ...BLANK, type, platforms: type === 'post' ? defaultPlatforms(accounts) : [] }); setMedia([]); setMusic(null); setSource({ type: 'creative', id: '' }); setHooks([]); setCaptions([]); setScript(null); setCarousel(null); setError(''); setStep('details'); };
  const meta = { topic: subjectOf(form), pillarName: (pillars.find((p) => String(p.id) === String(form.pillarId)) || {}).name || '' };

  const loadHooks = async () => {
    const req = requestFor(form);
    const res = await genHooks({ organizationId, ...req.args });
    if (res.error) { setError(msg(res, 'Could not write hooks. Try again in a moment.')); return false; }
    const opts = hookOptions(res.data?.hooks);
    if (opts.length === 0) { setError('The AI did not return any hooks. Try changing the brief.'); return false; }
    setHooks(opts); setNotes(res.data?.notes || []); setStep('hook'); return true;
  };

  const submit = async () => {
    setError('');
    const req = requestFor(form, media);
    if (!req) return;
    setSent({ media, source: source.id ? source : null, mediaUse: form.mediaUse });
    if (req.engine === 'hooks') { await loadHooks(); return; }
    if (req.engine === 'captions') {
      // the person's own images or video: no slides or script are generated, only the caption
      const res = await genCaptions({ organizationId, ...ownMediaCaptionsRequest(form, accounts) });
      if (res.error) { setError(msg(res, 'Could not write the caption. Try again in a moment.')); return; }
      setHookText(''); setCaptions(res.data?.captions || []); setQuality(res.data?.quality || null); setNotes(res.data?.notes || []); setStep('result'); return;
    }
    if (req.engine === 'scripts') {
      const res = await genScript({ organizationId, ...req.args });
      if (res.error) { setError(msg(res, 'Could not write the script. Try again in a moment.')); return; }
      setScript(scriptParts(res.data?.script)); setNotes(res.data?.notes || []); setScriptReview(res.data?.review || null); setStep('result'); return;
    }
    await previewCarousel();
  };

  // the person's pictures, when they chose to have the slides designed around them, each with what it is
  const referenceFields = () => {
    const files = referenceFilesFor(form, media);
    return { files, referenceRoles: files.map((_, i) => form.refRoles?.[i] || 'product_identity').join(',') || undefined };
  };

  // the storyboard is shown first; pictures are only made once it is accepted
  const previewCarousel = async () => {
    const req = requestFor(form, media);
    if (!req) return;
    setError('');
    const res = await planStoryboard({ organizationId, ...req.args, ...referenceFields() });
    if (res.error) { setError(msg(res, 'Could not plan the carousel. Try again in a moment.')); return; }
    setStoryboard(res.data || null);
    setStep('storyboard');
  };

  const generateFromStoryboard = async () => {
    const req = requestFor(form, media);
    if (!req || !storyboard) return;
    setError('');
    const res = await genCarousel({ organizationId, ...req.args, ...referenceFields(), approvedPlan: JSON.stringify(storyboard.plan), storyboardSignature: storyboard.signature });
    if (res.error) { setError(msg(res, 'That did not work. Try again in a moment.')); return; }
    const made = carouselParts(res.data?.carousel);
    if (made.failed || made.images.length === 0) { setError(`The carousel could not be built${made.errorMessage ? `: ${made.errorMessage}` : ''}. Try again in a moment.`); return; }
    setCarousel(made);
    const cap = await genCaptions({ organizationId, ...carouselCaptionRequest(form, accounts) });
    const first = cap.data?.captions?.[0] || null;
    setCarouselCaption({ caption: first, failed: !first, quality: cap.data?.quality || null });
    setStep('result');
    setStep('result');
  };

  // The finished image for the post: made from the product's photo or the person's uploaded reference photo (same engine as Creative Studio: brief, scene, the hook printed
  // on it, quality check). A problem here costs the image, never the caption.
  const makeImage = async (hook) => {
    const plan = postImagePlan({ form, product: products.find((p) => String(p.id) === String(form.productId)) || null, media, source: source.id ? source : null });
    const run = (imageRun.current += 1);
    if (plan.mode !== 'reference' && plan.mode !== 'product') { setImage({ status: plan.mode === 'nophoto' ? 'nophoto' : 'idle', creative: null, message: '' }); return; }
    setImage({ status: 'making', creative: null, message: '' });
    const product = products.find((p) => String(p.id) === String(form.productId)) || null;
    const fd = new FormData();
    Object.entries(postImageFields(form, { product, hookText: hook, pillarName: meta.pillarName })).forEach(([k, v]) => fd.append(k, v));
    if (plan.mode === 'reference') plan.files.forEach((f) => fd.append('referenceImages', f));
    const res = await genCreative({ organizationId, formData: fd });
    if (run !== imageRun.current) return;
    const made = (res.data?.creatives || []).find((c) => c.status === 'completed' && c.imageUrl);
    if (made) setImage({ status: 'done', creative: made, message: '' });
    else setImage({ status: 'failed', creative: null, message: res.error?.data?.message || 'The image could not be made this time. The caption is ready; you can try the image again.' });
  };
  const remakeImage = async () => {
    const run = (imageRun.current += 1);
    if (!image.creative) { await makeImage(hookText); return; }
    const before = image.creative;
    setImage({ status: 'making', creative: before, message: '' });
    const res = await regenCreative({ organizationId, creativeId: before.id });
    if (run !== imageRun.current) return;
    const c = res.data?.creative;
    if (c && c.status === 'completed' && c.imageUrl) setImage({ status: 'done', creative: c, message: '' });
    else setImage({ status: 'failed', creative: before, message: res.error?.data?.message || 'The new image could not be made this time.' });
  };
  const removeImage = () => { imageRun.current += 1; setImage((i) => ({ ...i, status: 'removed' })); };

  const useHook = async (option, text) => {
    setError('');
    const saved = await saveHooks({ organizationId, hooks: [hookToSave(option, text, meta)] });
    const hookId = saved.data?.hooks?.[0]?.id;
    if (!hookId) { setError(msg(saved, 'Could not keep that hook. Try again.')); return; }
    const res = await genCaptions({ organizationId, ...captionsRequest(form, hookId) });
    if (res.error) { setError(msg(res, 'Could not write the caption. Try again in a moment.')); return; }
    setHookText(text); setCaptions(res.data?.captions || []); setQuality(res.data?.quality || null); setNotes(res.data?.notes || []); setStep('result');
    makeImage(text); // not awaited: the caption is already on screen while the image is made
  };

  const makeVideo = async () => {
    setError('');
    const saved = await saveScript({ organizationId, ...scriptToSave(script, { scriptType: form.scriptType || 'reels', topic: meta.topic, pillarName: meta.pillarName, opportunityId: Number(form.opportunityId) || undefined }) });
    const id = saved.data?.script?.id;
    if (!id) { setError(msg(saved, 'Could not save the script. Try again.')); return; }
    const fd = new FormData(); Object.entries(videoFields(form, id)).forEach(([key, val]) => fd.append(key, val));
    if (music) fd.append('music', music);
    const res = await genVideo({ organizationId, formData: fd });
    if (res.error) { setError(`The script is saved, but the video could not be started${res.error?.data?.message ? `: ${res.error.data.message}` : '. Try again in a moment.'}`); return; }
    const made = res.data?.video || null;
    // The request answers "created" even when the video itself could not be made; say so, and do not call it "being made" (the credits go back for a failed video)
    if (made && made.status === 'failed') { setError(`The video could not be made${made.errorMessage ? `: ${made.errorMessage}` : ''}. Nothing was charged. Change the script or try again.`); return; }
    setMadeVideo(made); setStep('made');
  };

  // a post (or caption for the person's own media) shows the caption result; otherwise the kind's own result
  const captionResult = type === 'post' || usesOwnMedia(type, sent.media, sent.mediaUse);
  // uploads that were only a reference for the new image are not the post's media; uploads used as they are, are
  const postMedia = effectiveUse('post', sent.media, sent.mediaUse) === 'reference' ? [] : sent.media;
  return (
    <div data-create-flow={type} className="max-w-3xl">
      {step === 'details' && <DetailsStep form={form} set={set} idea={idea} startedFrom={startedFrom} onClearIdea={clearIdea} personas={personas} pillars={pillars} products={products} busy={busy} error={error} onBack={() => router.push('/content/create')} onSubmit={submit} media={media} setMedia={setMedia} source={source} setSource={setSource} organizationId={organizationId} music={music} setMusic={setMusic} />}
      {step === 'storyboard' && storyboard && <StoryboardStep plan={storyboard.plan} busy={busy} error={error} onGenerate={generateFromStoryboard} onAgain={previewCarousel} onBack={() => { setError(''); setStep('details'); }} />}
      {step === 'hook' && <HookStep options={hooks} notes={notes} busy={c.isLoading || sh.isLoading} error={error} onUse={useHook} onBack={() => { setError(''); setStep('details'); }} onRegenerate={loadHooks} />}
      {step === 'result' && captionResult && <PostGenerated captions={captions} hookText={hookText} defaultCta={form.cta} accounts={accounts} organizationId={organizationId} meta={meta} quality={quality} notes={notes} onHook={hooks.length > 0 && type === 'post' ? () => setStep('hook') : null} onAgain={restart} onEdit={() => setStep('details')} media={postMedia} source={sent.source} image={image} onRemakeImage={remakeImage} onRemoveImage={removeImage} />}
      {step === 'result' && !captionResult && type === 'video' && script && <VideoGenerated parts={script} setParts={setScript} notes={notes} review={scriptReview} busy={ss.isLoading || v.isLoading} error={error} onMake={makeVideo} onAgain={restart} onEdit={() => setStep('details')} />}
      {step === 'result' && !captionResult && type === 'carousel' && carousel && <CarouselGenerated parts={carousel} caption={carouselCaption.caption} captionError={carouselCaption.failed} captionQuality={carouselCaption.quality} notes={notes} organizationId={organizationId} meta={meta} onAgain={restart} onEdit={() => setStep('details')} />}
      {step === 'made' && <MadeCard type="video" video={madeVideo} organizationId={organizationId} onAgain={restart} onEdit={() => setStep('result')} />}
      {step === 'details' && <p className="mt-6 text-sm text-gray-500">Need a week of posts at once? <Link href="/content/library?type=batches" className="font-medium text-primary-600 hover:underline">Plan a week of content</Link>.</p>}
    </div>
  );
}
