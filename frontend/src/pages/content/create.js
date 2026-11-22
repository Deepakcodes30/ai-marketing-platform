import { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/router';
import Link from 'next/link';
import { useSelector } from 'react-redux';
import PageHeader from '../../components/common/PageHeader';
import AppLayout from '../../components/layout/AppLayout';
import Spinner from '../../components/common/Spinner';
import TypeStep from '../../components/content/create/TypeStep';
import DetailsStep from '../../components/content/create/DetailsStep';
import IdeasPanel from '../../components/content/create/IdeasPanel';
import HookStep from '../../components/content/create/HookStep';
import { PostGenerated, VideoGenerated, CarouselGenerated, MadeCard } from '../../components/content/create/Results';
import { useAuthGuard } from '../../hooks/useAuthGuard';
import { useWorkspaceGuard } from '../../hooks/useWorkspaceGuard';
import { useGenerateHooksMutation, useBulkCreateHooksMutation } from '../../store/api/hookApi';
import { useGenerateCaptionsMutation } from '../../store/api/captionApi';
import { useGenerateScriptMutation, useCreateScriptMutation } from '../../store/api/scriptApi';
import { useGenerateCarouselMutation } from '../../store/api/carouselApi';
import { useGenerateVideoMutation } from '../../store/api/videoApi';
import { useGetPersonasQuery } from '../../store/api/personaApi';
import { useGetContentPillarsQuery } from '../../store/api/contentPillarApi';
import { useGetProductsQuery } from '../../store/api/productApi';
import { useGetSocialAccountsQuery } from '../../store/api/socialAccountApi';
import { typeFromQuery } from '../../utils/quickCreate';
import { defaultPlatforms, requestFor, captionsRequest, carouselCaptionRequest, videoFields, subjectOf } from '../../utils/createContent';
import { hookOptions, hookToSave, scriptParts, scriptToSave, carouselParts } from '../../utils/generated';
import { ideaToForm } from '../../utils/ideas';

const BLANK = { type: '', goal: '', promo: '', personaId: '', tone: '', cta: '', hookStyle: '', pillarId: '', productId: '', opportunityId: '', direction: '', archetype: '', scriptType: 'reels', voiceover: false, platforms: [] };
const msg = (res, fallback) => res.error?.data?.message || fallback;

// One front door for making content. What, why and what for; then an editable "Generated content" made from the existing generators
// (hooks -> captions for a post, scripts -> video, the carousel generator plus a caption). The standalone Hooks, Captions, Scripts, Carousels and Videos
// pages are unchanged and stay under "More".
export default function CreateContentPage() {
  const { isLoading: authLoading } = useAuthGuard();
  const { isLoading: workspaceLoading } = useWorkspaceGuard();
  const organizationId = useSelector((state) => state.workspace.activeOrganizationId);
  const skip = { skip: !organizationId };
  const personas = useGetPersonasQuery(organizationId, skip).data?.personas || [];
  const pillars = useGetContentPillarsQuery(organizationId, skip).data?.pillars || [];
  const products = useGetProductsQuery(organizationId, skip).data?.products || [];
  const accountsQuery = useGetSocialAccountsQuery(organizationId, skip);
  const accounts = accountsQuery.data?.accounts || [];
  const router = useRouter();
  const presetDone = useRef(false);

  const [form, setForm] = useState(BLANK);
  const [step, setStep] = useState('type');
  const [error, setError] = useState('');
  const [hooks, setHooks] = useState([]);
  const [hookText, setHookText] = useState('');
  const [captions, setCaptions] = useState([]);
  const [idea, setIdea] = useState(null);
  const [scriptReview, setScriptReview] = useState(null);
  const [quality, setQuality] = useState(null);
  const [notes, setNotes] = useState([]);
  const [script, setScript] = useState(null);
  const [carousel, setCarousel] = useState(null);
  const [carouselCaption, setCarouselCaption] = useState({ caption: null, failed: false, quality: null });
  const [genHooks, h] = useGenerateHooksMutation();
  const [saveHooks, sh] = useBulkCreateHooksMutation();
  const [genCaptions, c] = useGenerateCaptionsMutation();
  const [genScript, sc] = useGenerateScriptMutation();
  const [saveScript, ss] = useCreateScriptMutation();
  const [genCarousel, k] = useGenerateCarouselMutation();
  const [genVideo, v] = useGenerateVideoMutation();
  // Arriving from the global Create menu (?type=post|carousel|video): the first question is already answered. Once, and only after the connected accounts are known,
  // so a post starts with the right platforms. Anything else in the address is ignored.
  useEffect(() => {
    if (presetDone.current || !router.isReady || !(accountsQuery.isSuccess || accountsQuery.isError)) return;
    presetDone.current = true;
    const t = typeFromQuery(router.query.type);
    if (t) { setForm((f) => ({ ...BLANK, ...f, type: t, platforms: t === 'post' ? defaultPlatforms(accounts) : [] })); setStep('details'); }
  }, [router.isReady, accountsQuery.isSuccess, accountsQuery.isError]); // eslint-disable-line react-hooks/exhaustive-deps
  const busy = h.isLoading || sc.isLoading || k.isLoading || c.isLoading;

  if (authLoading || workspaceLoading) return <div className="flex min-h-screen items-center justify-center bg-gray-50"><Spinner /></div>;

  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const pick = (type) => { setError(''); setForm((f) => ({ ...BLANK, ...f, type, platforms: type === 'post' ? defaultPlatforms(accounts) : [] })); setStep('details'); };
  // an idea from the Content Opportunity Engine fills in the form and goes along with the request, so the writer builds on its angle
  const startFromIdea = (i) => { setError(''); setIdea(i); setForm({ ...BLANK, ...ideaToForm(i, { products, pillars, defaultPlatforms: defaultPlatforms(accounts) }) }); setStep('details'); };
  const clearIdea = () => { setIdea(null); set({ opportunityId: '' }); };
  const restart = () => { setIdea(null); setScriptReview(null); setForm(BLANK); setHooks([]); setCaptions([]); setScript(null); setCarousel(null); setError(''); setStep('type'); };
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
    const req = requestFor(form);
    if (!req) return;
    if (req.engine === 'hooks') { await loadHooks(); return; }
    if (req.engine === 'scripts') {
      const res = await genScript({ organizationId, ...req.args });
      if (res.error) { setError(msg(res, 'Could not write the script. Try again in a moment.')); return; }
      setScript(scriptParts(res.data?.script)); setNotes(res.data?.notes || []); setScriptReview(res.data?.review || null); setStep('result'); return;
    }
    const res = await genCarousel({ organizationId, ...req.args });
    if (res.error) { setError(msg(res, 'That did not work. Try again in a moment.')); return; }
    setCarousel(carouselParts(res.data?.carousel));
    const cap = await genCaptions({ organizationId, ...carouselCaptionRequest(form, accounts) });
    const first = cap.data?.captions?.[0] || null;
    setCarouselCaption({ caption: first, failed: !first, quality: cap.data?.quality || null });
    setStep('result');
  };

  const useHook = async (option, text) => {
    setError('');
    const saved = await saveHooks({ organizationId, hooks: [hookToSave(option, text, meta)] });
    const hookId = saved.data?.hooks?.[0]?.id;
    if (!hookId) { setError(msg(saved, 'Could not keep that hook. Try again.')); return; }
    const res = await genCaptions({ organizationId, ...captionsRequest(form, hookId) });
    if (res.error) { setError(msg(res, 'Could not write the caption. Try again in a moment.')); return; }
    setHookText(text); setCaptions(res.data?.captions || []); setQuality(res.data?.quality || null); setNotes(res.data?.notes || []); setStep('result');
  };

  const makeVideo = async () => {
    setError('');
    const saved = await saveScript({ organizationId, ...scriptToSave(script, { scriptType: form.scriptType || 'reels', topic: meta.topic, pillarName: meta.pillarName, opportunityId: Number(form.opportunityId) || undefined }) });
    const id = saved.data?.script?.id;
    if (!id) { setError(msg(saved, 'Could not save the script. Try again.')); return; }
    const fd = new FormData(); Object.entries(videoFields(form, id)).forEach(([key, val]) => fd.append(key, val));
    const res = await genVideo({ organizationId, formData: fd });
    if (res.error) { setError(`The script is saved, but the video could not be started${res.error?.data?.message ? `: ${res.error.data.message}` : '. Try again in a moment.'}`); return; }
    setStep('made');
  };

  return (
    <AppLayout>
      <PageHeader title="Create content" description={<>Tell us what you want and why. Your brand, audience and past results are applied for you. <Link href="/content/strategy" className="font-medium text-primary-600 hover:underline">Review your strategy &amp; voice</Link>.</>} />
      <div className="max-w-3xl">
        {step === 'type' && <TypeStep onPick={pick} />}
        {step === 'type' && <IdeasPanel organizationId={organizationId} onUse={startFromIdea} />}
        {step === 'details' && <DetailsStep form={form} set={set} idea={idea} onClearIdea={clearIdea} personas={personas} pillars={pillars} products={products} busy={busy} error={error} onBack={() => setStep('type')} onSubmit={submit} />}
        {step === 'hook' && <HookStep options={hooks} notes={notes} busy={c.isLoading || sh.isLoading} error={error} onUse={useHook} onBack={() => { setError(''); setStep('details'); }} onRegenerate={loadHooks} />}
        {step === 'result' && form.type === 'post' && <PostGenerated captions={captions} hookText={hookText} defaultCta={form.cta} accounts={accounts} organizationId={organizationId} meta={meta} quality={quality} notes={notes} onHook={() => setStep('hook')} onAgain={restart} onEdit={() => setStep('details')} />}
        {step === 'result' && form.type === 'video' && script && <VideoGenerated parts={script} setParts={setScript} notes={notes} review={scriptReview} busy={ss.isLoading || v.isLoading} error={error} onMake={makeVideo} onAgain={restart} onEdit={() => setStep('details')} />}
        {step === 'result' && form.type === 'carousel' && carousel && <CarouselGenerated parts={carousel} caption={carouselCaption.caption} captionError={carouselCaption.failed} captionQuality={carouselCaption.quality} notes={notes} organizationId={organizationId} meta={meta} onAgain={restart} onEdit={() => setStep('details')} />}
        {step === 'made' && <MadeCard type="video" onAgain={restart} onEdit={() => setStep('result')} />}
        {(step === 'type' || step === 'details') && <p className="mt-8 text-sm text-gray-500">Need a week of posts at once? <Link href="/content/library?type=batches" className="font-medium text-primary-600 hover:underline">Plan a week of content</Link>.</p>}
      </div>
    </AppLayout>
  );
}
