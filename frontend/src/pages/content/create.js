import { useState } from 'react';
import Link from 'next/link';
import { useSelector } from 'react-redux';
import AppLayout from '../../components/layout/AppLayout';
import Spinner from '../../components/common/Spinner';
import TypeStep from '../../components/content/create/TypeStep';
import DetailsStep from '../../components/content/create/DetailsStep';
import { CaptionResults, MadeCard } from '../../components/content/create/Results';
import { useAuthGuard } from '../../hooks/useAuthGuard';
import { useWorkspaceGuard } from '../../hooks/useWorkspaceGuard';
import { useGenerateCaptionsMutation } from '../../store/api/captionApi';
import { useGenerateCarouselMutation } from '../../store/api/carouselApi';
import { useGenerateVideoMutation } from '../../store/api/videoApi';
import { useGetPersonasQuery } from '../../store/api/personaApi';
import { useGetContentPillarsQuery } from '../../store/api/contentPillarApi';
import { useGetProductsQuery } from '../../store/api/productApi';
import { useGetSocialAccountsQuery } from '../../store/api/socialAccountApi';
import { defaultPlatforms, requestFor, buildBrief } from '../../utils/createContent';

const BLANK = { type: '', goal: '', promo: '', audience: '', tone: '', cta: '', hookStyle: '', pillarName: '', productName: '', archetype: '', scriptType: 'reels', voiceover: false, platforms: [] };

// One front door for making content: what, why, and what for. The existing generators do the work; Hooks, Captions, Scripts, Carousels and Videos stay
// available under "More" for anyone who wants their own controls.
export default function CreateContentPage() {
  const { isLoading: authLoading } = useAuthGuard();
  const { isLoading: workspaceLoading } = useWorkspaceGuard();
  const organizationId = useSelector((state) => state.workspace.activeOrganizationId);
  const skip = { skip: !organizationId };
  const personas = useGetPersonasQuery(organizationId, skip).data?.personas || [];
  const pillars = useGetContentPillarsQuery(organizationId, skip).data?.pillars || [];
  const products = useGetProductsQuery(organizationId, skip).data?.products || [];
  const accounts = useGetSocialAccountsQuery(organizationId, skip).data?.accounts || [];

  const [form, setForm] = useState(BLANK);
  const [step, setStep] = useState('type');
  const [captions, setCaptions] = useState([]);
  const [error, setError] = useState('');
  const [genCaptions, c] = useGenerateCaptionsMutation();
  const [genCarousel, k] = useGenerateCarouselMutation();
  const [genVideo, v] = useGenerateVideoMutation();
  const busy = c.isLoading || k.isLoading || v.isLoading;

  if (authLoading || workspaceLoading) return <div className="flex min-h-screen items-center justify-center bg-gray-50"><Spinner /></div>;

  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const pick = (type) => { setError(''); setForm((f) => ({ ...BLANK, ...f, type, platforms: type === 'post' ? defaultPlatforms(accounts) : [] })); setStep('details'); };
  const restart = () => { setForm(BLANK); setCaptions([]); setError(''); setStep('type'); };

  const submit = async () => {
    setError('');
    const req = requestFor(form);
    if (!req) return;
    let res;
    if (req.engine === 'captions') res = await genCaptions({ organizationId, ...req.args });
    else if (req.engine === 'carousels') res = await genCarousel({ organizationId, ...req.args });
    else { const fd = new FormData(); Object.entries(req.fields).forEach(([key, val]) => fd.append(key, val)); res = await genVideo({ organizationId, formData: fd }); }
    if (res.error) { setError(res.error?.data?.message || 'That did not work. Try again in a moment.'); return; }
    if (req.engine === 'captions') setCaptions(res.data?.captions || []);
    setStep('result');
  };

  return (
    <AppLayout>
      <h1 className="font-display text-2xl font-bold text-ink-900">Create content</h1>
      <p className="mt-1 text-sm text-gray-500">Tell us what you want and why. Your brand, audience and past results are applied for you.</p>
      <div className="mt-6 max-w-3xl">
        {step === 'type' && <TypeStep onPick={pick} />}
        {step === 'details' && <DetailsStep form={form} set={set} personas={personas} pillars={pillars} products={products} busy={busy} error={error} onBack={() => setStep('type')} onSubmit={submit} />}
        {step === 'result' && form.type === 'post' && <CaptionResults captions={captions} accounts={accounts} organizationId={organizationId} meta={{ topic: buildBrief(form), pillarName: form.pillarName }} onAgain={restart} onEdit={() => setStep('details')} />}
        {step === 'result' && form.type !== 'post' && <MadeCard type={form.type} onAgain={restart} onEdit={() => setStep('details')} />}
        {step !== 'result' && <p className="mt-8 text-sm text-gray-500">Need a week of posts at once? <Link href="/content-batches" className="font-medium text-primary-600 hover:underline">Plan a week of content</Link>.</p>}
      </div>
    </AppLayout>
  );
}
