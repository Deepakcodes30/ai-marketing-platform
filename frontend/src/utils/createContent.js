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

// Can the form be submitted? goal and promo are required; everything else is optional.
export const canSubmit = ({ type, goal, promo, platforms }) => {
  if (type === 'ad') return false;
  if (!GOALS.some((g) => g.key === goal)) return false;
  if (promoProblem(type, promo)) return false;
  if (type === 'post' && !(platforms && platforms.length)) return false;
  return true;
};

// The first request each choice makes. A social post starts with hooks (the caption is written around the one picked), a video starts with a script
// (the video is made from it once edited), a carousel is made straight away.
export const requestFor = (form) => {
  const topic = subjectOf(form);
  const fields = choices(form);
  if (form.type === 'post') return { engine: 'hooks', args: { topic, ...fields } };
  if (form.type === 'carousel') return { engine: 'carousels', args: { topic, ...fields, archetype: form.archetype || undefined } };
  if (form.type === 'video') return { engine: 'scripts', args: { topic, ...fields, scriptType: form.scriptType || 'reels' } };
  return null;
};

// Second step of a social post: captions written around the saved hook.
export const captionsRequest = (form, hookId) => ({ topic: subjectOf({ ...form, type: 'post' }), ...choices({ ...form, type: 'post' }), hookId: hookId || undefined, platforms: form.platforms });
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
