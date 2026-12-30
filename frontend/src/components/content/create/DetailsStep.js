import Link from 'next/link';
import { Sparkles } from 'lucide-react';
import Advanced from '../../common/Advanced';
import { contentAdvancedChanged } from '../../../utils/disclosure';
import { CONTENT_TYPES, GOALS, PLATFORMS, TONES, HOOK_STYLES, VIDEO_TYPES, TOPIC_LIMITS, DIRECTION_MAX, BACKDROPS, promoProblem, canSubmit, missingProductFacts, usesOwnMedia, postImagePlan, postImageNote, requestFor } from '../../../utils/createContent';
import { MediaSection } from './MediaUpload';
import CreditCost from '../../common/CreditCost';
import { createSteps } from '../../../utils/creditCost';

const ARCHETYPES = { editorial: 'Editorial', educational: 'Educational', product_led: 'Product-led', comparison: 'Comparison', storytelling: 'Storytelling', data: 'Data', contrarian: 'Contrarian', before_after: 'Before / After', list: 'List', founder_pov: 'Founder POV' };
const field = 'mt-1 block w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-ink-900 outline-none focus:ring-2 focus:ring-primary-400';
const chip = (on) => `rounded-full px-3 py-1.5 text-xs font-medium transition ${on ? 'bg-primary-500 text-white' : 'bg-gray-100 text-gray-500 hover:bg-gray-200'}`;

// Goal, what is being promoted, the audience (taken from what the app already knows), and the optional extras behind "Advanced".
export default function DetailsStep({ form, set, idea, startedFrom = [], onClearIdea, personas, pillars, products, busy, error, onBack, onSubmit, media = [], setMedia = () => {}, source = { type: 'creative', id: '' }, setSource = () => {}, organizationId, music = null, setMusic = () => {} }) {
  const type = CONTENT_TYPES.find((t) => t.key === form.type);
  const limit = TOPIC_LIMITS[form.type];
  const problem = form.promo ? promoProblem(form.type, form.promo) : null;
  const chosenProduct = products.find((p) => String(p.id) === String(form.productId)) || null;
  const missing = missingProductFacts(chosenProduct);
  const ownMedia = usesOwnMedia(form.type, media, form.mediaUse);
  const imagePlan = postImagePlan({ form, product: chosenProduct, media, source }); // a carousel or video made from the person's files is written up as a caption, so it needs a platform
  const togglePlatform = (p) => set({ platforms: form.platforms.includes(p) ? form.platforms.filter((x) => x !== p) : [...form.platforms, p] });

  if (form.type === 'ad') {
    return (
      <section aria-label="Ad creative">
        <button type="button" onClick={onBack} className="text-sm text-primary-600 hover:underline">← Change what to create</button>
        <h2 className="mt-3 font-display text-lg font-semibold text-ink-900">Ad creative</h2>
        <p className="mt-1 text-sm text-gray-500">Ad images start from a product photo and are made in Creative Studio, which has its own controls for them.</p>
        <Link href="/content/library?type=images" className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-primary-500 px-4 py-2 text-sm font-medium text-white hover:bg-primary-600">Open Creative Studio</Link>
      </section>
    );
  }

  return (
    <form aria-label={`Create a ${type.label.toLowerCase()}`} onSubmit={(e) => { e.preventDefault(); if (canSubmit(form, media) && !busy) onSubmit(); }}>
      {onBack && <button type="button" onClick={onBack} className="text-sm text-primary-600 hover:underline">← Change what to create</button>}
      <h2 className="mt-3 font-display text-lg font-semibold text-ink-900">{type.label}</h2>

      {startedFrom.length > 0 && <p id="started-from" className="mt-3 rounded-lg bg-primary-50 px-3 py-2 text-xs text-primary-800">Starting from {startedFrom.join(' · ')}. You can change any of it below.</p>}

      {idea && form.opportunityId && (
        <div id="idea-card" className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <p className="font-medium">Built on your idea: {idea.angle}</p>
          <p className="mt-1 text-xs text-amber-800">For {idea.audience}. {idea.insight}</p>
          {Array.isArray(idea.evidence) && idea.evidence.length > 0 && <p className="mt-1 text-xs text-amber-800">Rests on: {idea.evidence.join(' · ')}</p>}
          <button type="button" onClick={onClearIdea} className="mt-2 text-xs font-medium text-amber-900 underline">Write without this idea</button>
        </div>
      )}

      <fieldset className="mt-5">
        <legend className="text-sm font-medium text-gray-700">What is the goal?</legend>
        <div className="mt-2 flex flex-wrap gap-2" role="radiogroup" aria-label="Goal">
          {GOALS.map((g) => <button key={g.key} type="button" role="radio" aria-checked={form.goal === g.key} onClick={() => set({ goal: g.key })} className={chip(form.goal === g.key)}>{g.label}</button>)}
        </div>
      </fieldset>

      <div className="mt-5">
        <label htmlFor="promo" className="text-sm font-medium text-gray-700">What are you promoting?</label>
        <textarea id="promo" rows={3} value={form.promo} maxLength={limit.max} onChange={(e) => set({ promo: e.target.value })} placeholder="A product, an offer or a topic - e.g. Our new leather backpack, 20% off this week" className={field} />
        {problem && <p className="mt-1 text-xs text-danger-500">{problem}</p>}
        {form.type === 'post' && products.length > 0 && (
          <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-gray-400">Or pick a product:
            {products.slice(0, 6).map((p) => <button key={p.id} type="button" aria-pressed={String(form.productId) === String(p.id)} onClick={() => set({ productId: String(form.productId) === String(p.id) ? '' : String(p.id), promo: form.promo || p.name })} className={`rounded-full border px-2.5 py-1 hover:border-primary-200 ${String(form.productId) === String(p.id) ? 'border-primary-300 bg-primary-50 text-primary-700' : 'border-gray-200 text-gray-600'}`}>{p.name}</button>)}
          </div>
        )}
      </div>

      <div className="mt-5 rounded-xl bg-gray-50 px-4 py-3 text-sm text-gray-600" id="audience-note">
        <p className="font-medium text-gray-700">Audience</p>
        <p className="mt-0.5">{personas.length > 0 ? `Written for ${personas.find((p) => p.isPrimary) ? `your main audience (${personas.find((p) => p.isPrimary).name})` : 'your customers'}, using your brand information and what has worked before. Pick a different audience, or a product, under Advanced settings.` : 'Written for your customers, using your brand information and what has worked before. Add an audience in Settings to sharpen this.'}</p>
      </div>

      <MediaSection type={form.type} media={media} setMedia={(files) => { setMedia(files); set({ refRoles: [] }); }} roles={form.refRoles} setRoles={(refRoles) => set({ refRoles })} source={source} setSource={setSource} organizationId={organizationId} mediaUse={form.mediaUse || 'reference'} setMediaUse={(mediaUse) => set({ mediaUse })} />
      {form.type === 'post' && (
        <div id="post-image" className="mt-3 rounded-xl bg-gray-50 px-4 py-3 text-sm text-gray-600">
          <label className="flex items-center gap-2 font-medium text-gray-700"><input type="checkbox" id="make-image" checked={form.makeImage !== false} onChange={(e) => set({ makeImage: e.target.checked })} />Make a finished image with the post <CreditCost action="creative_generate" className="font-normal" /></label>
          <p id="post-image-note" className="mt-1 text-xs text-gray-500">{postImageNote(imagePlan)}</p>
        </div>
      )}

      <Advanced changed={contentAdvancedChanged(form).length}>
        <div className="mt-3 grid gap-4 rounded-xl border border-gray-200 bg-white p-4 sm:grid-cols-2">
          {(form.type === 'post' || ownMedia) && (
            <div className="sm:col-span-2"><span className="text-xs font-medium text-gray-500">Platform</span>
              <div className="mt-1.5 flex flex-wrap gap-2">{PLATFORMS.map((p) => <button key={p} type="button" aria-pressed={form.platforms.includes(p)} onClick={() => togglePlatform(p)} className={`${chip(form.platforms.includes(p))} capitalize`}>{p}</button>)}</div>
            </div>
          )}
          <label className="text-xs font-medium text-gray-500">Content pillar
            <select aria-label="Content pillar" value={form.pillarId} onChange={(e) => set({ pillarId: e.target.value })} className={field}><option value="">Let the AI choose</option>{pillars.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
          <label className="text-xs font-medium text-gray-500">Audience segment
            <select aria-label="Audience segment" value={form.personaId} onChange={(e) => set({ personaId: e.target.value })} className={field}><option value="">{personas.some((p) => p.isPrimary) ? 'My main audience' : 'My customers in general'}</option>{personas.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
          <div>
            <label className="text-xs font-medium text-gray-500">Product
              <select aria-label="Product" value={form.productId} onChange={(e) => set({ productId: e.target.value })} className={field}><option value="">No specific product</option>{products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
            {form.type === 'carousel' && chosenProduct && (
              <label className="mt-2 flex items-center gap-2 text-sm text-gray-700"><input type="checkbox" id="use-product-photo" checked={form.useProductPhoto !== false} onChange={(e) => set({ useProductPhoto: e.target.checked })} />Use this product&apos;s photo through the carousel</label>
            )}
            {form.type === 'carousel' && chosenProduct && form.useProductPhoto !== false && !(chosenProduct.images && chosenProduct.images.length) && <p id="product-photo-missing" className="mt-1 text-xs text-gray-500">{chosenProduct.name} has no photos yet, so the carousel will use text layouts on your brand colors instead.</p>}
            {missing.length > 0 && <p id="product-missing" className="mt-1 text-xs text-gray-500">{chosenProduct.name} has no {missing.join(', ')} saved, so the copy will stay general about it. <Link href="/settings?view=products" className="font-medium text-primary-600 hover:underline">Add them</Link> for stronger copy.</p>}
          </div>
          {form.type !== 'video' && (
            <label className="text-xs font-medium text-gray-500">Tone
              <select aria-label="Tone" value={form.tone} onChange={(e) => set({ tone: e.target.value })} className={field}><option value="">Use my brand voice</option>{TONES.map((t) => <option key={t} value={t}>{t}</option>)}</select></label>
          )}
          {form.type === 'post' && (
            <label className="text-xs font-medium text-gray-500">Hook style
              <select aria-label="Hook style" value={form.hookStyle} onChange={(e) => set({ hookStyle: e.target.value })} className={field}><option value="">Let the AI choose</option>{HOOK_STYLES.map((t) => <option key={t} value={t}>{t}</option>)}</select></label>
          )}
          {form.type !== 'video' && (
            <label className="text-xs font-medium text-gray-500">Call to action
              <input aria-label="Call to action" value={form.cta} maxLength={40} onChange={(e) => set({ cta: e.target.value })} placeholder="e.g. Shop now" className={field} /></label>
          )}
          {form.type === 'carousel' && (
            <>
              <label className="text-xs font-medium text-gray-500">Style of carousel
                <select aria-label="Style of carousel" value={form.archetype} onChange={(e) => set({ archetype: e.target.value })} className={field}><option value="">Auto (best fit)</option>{Object.entries(ARCHETYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
              <label className="text-xs font-medium text-gray-500">Continuous AI background
                <select aria-label="Continuous AI background" value={form.backdrop || 'auto'} onChange={(e) => set({ backdrop: e.target.value })} className={field}>{BACKDROPS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select></label>
            </>
          )}
          {form.type === 'video' && (
            <>
              <label className="text-xs font-medium text-gray-500">Video type
                <select aria-label="Video type" value={form.scriptType} onChange={(e) => set({ scriptType: e.target.value })} className={field}>{VIDEO_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}</select></label>
              <label className="flex items-center gap-2 self-end text-sm text-gray-700"><input type="checkbox" checked={form.voiceover} onChange={(e) => set({ voiceover: e.target.checked })} />Add a voiceover</label>
              {!ownMedia && (
                <div className="sm:col-span-2">
                  <label htmlFor="video-music" className="text-xs font-medium text-gray-500">Background music (optional, your own licensed track)</label>
                  <input id="video-music" aria-label="Background music" type="file" accept="audio/mpeg,audio/mp3,audio/wav,audio/x-wav,audio/mp4,audio/x-m4a,audio/aac,audio/ogg,audio/flac,.mp3,.wav,.m4a,.aac,.ogg,.flac" onChange={(e) => setMusic(e.target.files?.[0] || null)} className="mt-1 block w-full max-w-full text-sm text-gray-500" />
                  <p className="mt-1 text-xs text-gray-400">{music ? `${music.name} will play under the video.` : 'MP3, WAV, M4A, AAC, OGG or FLAC, up to 15 MB and 10 minutes.'}</p>
                </div>
              )}
            </>
          )}
          <label className="text-xs font-medium text-gray-500 sm:col-span-2">Anything else the AI should know (optional)
            <textarea aria-label="Extra direction" rows={2} value={form.direction} maxLength={DIRECTION_MAX} onChange={(e) => set({ direction: e.target.value })} placeholder="e.g. Mention the monsoon sale, keep it under three sentences" className={field} /></label>
        </div>
      </Advanced>

      {error && <p role="alert" className="mt-4 text-sm text-danger-500">{error}</p>}
      <div className="mt-6 flex flex-wrap items-center gap-x-3 gap-y-2">
        <button type="submit" disabled={!canSubmit(form, media) || busy} className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-primary-500 px-4 py-2 text-sm font-medium text-white hover:bg-primary-600 disabled:opacity-50"><Sparkles size={15} />{busy ? 'Creating…' : ownMedia ? 'Write the caption' : `Create ${type.label.toLowerCase()}`}</button>
        <CreditCost steps={createSteps({ engine: (requestFor(form, media) || {}).engine, imageMode: imagePlan.mode })} showBreakdown />
        {form.type === 'video' && !ownMedia && <span className="text-xs text-gray-400">Videos are slideshow-style, not photorealistic footage.</span>}
      </div>
    </form>
  );
}
