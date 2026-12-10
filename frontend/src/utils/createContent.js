// The "Create content" flow as plain data and functions (no React, no network), so every rule can be tested.
// One question - "What do you want to create?" - then a goal and what is being promoted. The existing generators are the engines; this file only decides
// which one a choice goes to and builds the typed request they receive: the subject as `topic`, and every choice as its own field (product, audience and pillar
// as ids), so the server resolves them to real records instead of reading them out of a sentence.

export const CONTENT_TYPES = [
  { key: 'post', label: 'Social post', hint: 'A caption written for the platforms you pick, ready to save as a draft.', engine: 'captions' },
  { key: 'carousel', label: 'Carousel', hint: 'One story across several designed slides, in your brand colors.', engine: 'carousels' },
  { key: 'video', label: 'Video', hint: 'A short slideshow-style video built from a script.', engine: 'videos' },
  { key: 'ad', label: 'Ad creative', hint: 'Ad images are made in Creative Studio.', engine: 'creatives', handoff: '/content/library?type=images' },
];

export const GOALS = [
  { key: 'awareness', label: 'Awareness', phrase: 'build awareness' },
  { key: 'engagement', label: 'Engagement', phrase: 'spark engagement' },
  { key: 'conversion', label: 'Conversion', phrase: 'drive sales or sign-ups' },
  { key: 'launch', label: 'Product launch', phrase: 'announce a product launch' },
  { key: 'education', label: 'Education', phrase: 'educate the audience' },
  { key: 'community', label: 'Community', phrase: 'build community' },
];

export const PLATFORMS = ['instagram', 'facebook', 'linkedin', 'tiktok', 'youtube'];
export const TONES = ['Friendly', 'Professional', 'Playful', 'Bold', 'Inspiring', 'Straightforward'];
export const HOOK_STYLES = ['Question', 'Bold claim', 'Story', 'Statistic', 'Problem first'];
export const VIDEO_TYPES = [
  { value: 'reels', label: 'Reels' }, { value: 'tiktok', label: 'TikTok' }, { value: 'shorts', label: 'Shorts' }, { value: 'ugc', label: 'UGC' },
  { value: 'founder_video', label: 'Founder video' }, { value: 'product_demo', label: 'Product demonstration' }, { value: 'educational', label: 'Educational' }, { value: 'testimonial', label: 'Testimonial' },
];

// What each engine will accept for `topic` (the server's own limits). `topic` is now ONLY what the piece is about; the goal, product, audience, pillar, tone, hook style
// and call to action travel as their own fields (see `choices`), so none of them can be cut off to make a long sentence fit.
export const TOPIC_LIMITS = { post: { min: 3, max: 200 }, carousel: { min: 5, max: 300 }, video: { min: 3, max: 200 } };
export const DIRECTION_MAX = 600;

const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const idOf = (v) => { const n = Number(v); return Number.isInteger(n) && n > 0 ? n : undefined; };

// The subject of the piece, cut to the engine's limit. Returns '' when there is nothing to promote.
export const subjectOf = ({ type, promo }) => {
  const limit = TOPIC_LIMITS[type]; const base = clean(promo);
  if (!limit || !base) return '';
  return base.length > limit.max ? `${base.slice(0, limit.max - 1).trimEnd()}…` : base;
};

// The person's choices as typed fields: ids for the things that exist in the workspace (product, audience, pillar), the goal as a key, the rest as short text.
// Empty choices are left out so the server falls back to its defaults (the main audience, no forced product).
export const choices = (form) => {
  const out = {
    objective: form.goal || undefined,
    productId: idOf(form.productId), personaId: idOf(form.personaId), pillarId: idOf(form.pillarId), opportunityId: idOf(form.opportunityId),
    tone: clean(form.tone) || undefined, cta: clean(form.cta) || undefined,
    hookStyle: form.type === 'post' ? clean(form.hookStyle) || undefined : undefined,
    direction: clean(form.direction).slice(0, DIRECTION_MAX) || undefined,
  };
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v !== undefined));
};

// What a chosen product has not got that stronger copy would use. The same list the server checks (contextPack.missingProductFacts).
export const missingProductFacts = (product) => {
  if (!product) return [];
  const has = (v) => (Array.isArray(v) ? v.filter(Boolean).length > 0 : !!v);
  const out = [];
  if (!has(product.description)) out.push('description');
  if (!has(product.features)) out.push('features');
  if (!has(product.benefits)) out.push('benefits');
  if (product.price === null || product.price === undefined || product.price === '') out.push('price');
  if (!has(product.images)) out.push('photos');
  return out;
};

export const promoProblem = (type, promo) => {
  const limit = TOPIC_LIMITS[type]; const n = clean(promo).length;
  if (!limit) return null;
  if (n === 0) return 'Say what you are promoting.';
  if (n < limit.min) return `Add a few more words (at least ${limit.min} characters).`;
  return null;
};

// The platforms a social post is written for by default: those the person has connected, else Instagram.
export const defaultPlatforms = (accounts = []) => {
  const seen = [];
  for (const a of accounts) if (a && a.status === 'connected' && PLATFORMS.includes(a.platform) && !seen.includes(a.platform)) seen.push(a.platform);
  return seen.length ? seen : ['instagram'];
};

export const accountsFor = (accounts = [], platform) => (accounts || []).filter((a) => a && a.status === 'connected' && a.platform === platform);

// ---- The person's own media (optional on all three). A post carries it as it is; for a carousel or a video it REPLACES the generated slides or video, and the AI writes
// the caption around it.
export const MEDIA_MAX = 10;
export const MEDIA_IMAGE_BYTES = 5 * 1024 * 1024;
export const MEDIA_ACCEPT = 'image/png,image/jpeg,image/webp,video/mp4,video/quicktime,video/webm';
const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const VIDEO_TYPES_OK = ['video/mp4', 'video/quicktime', 'video/webm'];
export const isVideoFile = (f) => VIDEO_TYPES_OK.includes(f && f.type);
export const isImageFile = (f) => IMAGE_TYPES.includes(f && f.type);

// What is wrong with these files for this kind of content, in words the person can act on; null when they are fine (or there are none: media is optional).
export const mediaProblem = (type, files = []) => {
  if (!files.length) return null;
  if (!files.every((f) => isImageFile(f) || isVideoFile(f))) return 'Use PNG, JPG or WebP images, or an MP4, MOV or WebM video.';
  const videos = files.filter(isVideoFile).length; const images = files.length - videos;
  if (images && files.some((f) => isImageFile(f) && f.size > MEDIA_IMAGE_BYTES)) return 'Each image must be under 5 MB.';
  if (videos > 1) return 'Only one video can be used. Remove the others.';
  if (videos && images) return 'Use images or one video, not both.';
  if (files.length > MEDIA_MAX) return `Use up to ${MEDIA_MAX} images.`;
  if (type === 'carousel') { if (videos) return 'A carousel is made of images. Remove the video, or create a video instead.'; if (images < 2) return 'Add at least 2 images for a carousel.'; }
  if (type === 'video' && images) return 'Add one video file, or remove these to have the AI make a video.';
  return null;
};

// With files attached, a carousel or a video is made from them (no slides or script are generated); a post always keeps them as its media.
export const usesOwnMedia = (type, files = []) => (type === 'carousel' || type === 'video') && files.length > 0;

// Can the form be submitted? goal and promo are required; everything else is optional.
export const canSubmit = ({ type, goal, promo, platforms }, media = []) => {
  if (type === 'ad') return false;
  if (!GOALS.some((g) => g.key === goal)) return false;
  if (promoProblem(type, promo)) return false;
  if (mediaProblem(type, media)) return false;
  if (type === 'post' && !(platforms && platforms.length)) return false;
  return true;
};

// The carousel's look: whether the chosen product's photo runs through the slides (on by default, and only sent when a product is chosen), and whether one generated
// background picture runs across them ('auto' leaves it to the style of carousel).
export const BACKDROPS = [{ value: 'auto', label: 'Auto' }, { value: 'always', label: 'Always' }, { value: 'never', label: 'Never' }];
export const carouselVisuals = (form) => ({
  ...(idOf(form.productId) && form.useProductPhoto === false ? { useProductPhoto: false } : {}),
  ...(form.backdrop === 'always' ? { useGeneratedBackdrop: true } : form.backdrop === 'never' ? { useGeneratedBackdrop: false } : {}),
});

// The first request each choice makes. A social post starts with hooks (the caption is written around the one picked), a video starts with a script
// (the video is made from it once edited), a carousel is made straight away.
export const requestFor = (form, media = []) => {
  const topic = subjectOf(form);
  const fields = choices(form);
  // the person's own images or video: the caption is the only thing left to write
  if (usesOwnMedia(form.type, media)) return { engine: 'captions', args: ownMediaCaptionsRequest(form) };
  if (form.type === 'post') return { engine: 'hooks', args: { topic, ...fields } };
  if (form.type === 'carousel') return { engine: 'carousels', args: { topic, ...fields, archetype: form.archetype || undefined, ...carouselVisuals(form) } };
  if (form.type === 'video') return { engine: 'scripts', args: { topic, ...fields, scriptType: form.scriptType || 'reels' } };
  return null;
};

// Second step of a social post: captions written around the saved hook.
export const captionsRequest = (form, hookId) => ({ topic: subjectOf({ ...form, type: 'post' }), ...choices({ ...form, type: 'post' }), hookId: hookId || undefined, platforms: form.platforms });
// A caption for the person's own media: no hook step, the platforms they picked (or the first connected one, filled in by the caller when none is chosen).
export const ownMediaCaptionsRequest = (form, accounts) => ({ topic: subjectOf({ ...form, type: 'post' }), ...choices({ ...form, type: 'post', hookStyle: '' }), platforms: form.platforms && form.platforms.length ? form.platforms : defaultPlatforms(accounts).slice(0, 1) });
// A carousel's caption: no hook, same choices, one platform (the first chosen/connected one).
export const carouselCaptionRequest = (form, accounts) => ({ topic: subjectOf({ ...form, type: 'post' }), ...choices({ ...form, type: 'post', hookStyle: '' }), platforms: defaultPlatforms(accounts).slice(0, 1) });
// Video: the form fields for videos/generate once a script has been saved.
export const videoFields = (form, scriptId) => ({ scriptId: String(scriptId), includeVoiceover: String(!!form.voiceover), includeCaptions: 'true' });

// A generated caption, as saved to the caption library.
// `generatedText` is the caption exactly as the server wrote it and `cta` the call to action added to it: with the signed token they let the server see that the
// text it quality-checked is still the text being saved (see captions bulk-create).
export const captionToSave = (c, { topic, pillarName }, { cta, generatedText } = {}) => ({
  platform: c.platform, text: c.text, hashtags: c.hashtags || [], topic, pillarName: pillarName || undefined,
  ...(c.qualityToken ? { qualityToken: c.qualityToken, generatedText: generatedText !== undefined ? generatedText : c.text, appendedCta: clean(cta) || undefined } : {}),
});

// Where the person goes to see the finished thing.
export const resultLink = (type) => ({ post: { href: '/content/drafts', label: 'Open Drafts' }, carousel: { href: '/content/library?type=carousels', label: 'Open the carousel' }, video: { href: '/content/library?type=videos', label: 'Open the video' } }[type] || null);

// Where each kind of content is made: the matching tab of the Library, which shows this same form with what was made before listed under it.
export const LIBRARY_TYPE = { post: 'posts', carousel: 'carousels', video: 'videos', ad: 'images' };
export const createHref = (type) => `/content/library?type=${LIBRARY_TYPE[type] || 'posts'}`;
