// The "Create content" flow as plain data and functions (no React, no network), so every rule can be tested.
// One question - "What do you want to create?" - then a goal and what is being promoted. The existing generators are the engines; this file only decides
// which one a choice goes to and writes the brief they receive. Their endpoints take a single `topic` text, so the goal and the optional extras travel inside it.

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

// What each engine will accept for `topic` (the server's own limits).
export const TOPIC_LIMITS = { post: { min: 3, max: 200 }, carousel: { min: 5, max: 300 }, video: { min: 3, max: 200 } };

const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();

// The text sent as `topic`: what is being promoted, then the goal and any optional extras. Too long -> the extras are dropped from the end first
// (hook style, CTA, tone, audience), then the promoted text is cut. The goal is kept as long as there is room. Returns '' when there is nothing to promote.
export const buildBrief = ({ type, goal, promo, audience, tone, cta, hookStyle }) => {
  const limit = TOPIC_LIMITS[type];
  const base = clean(promo);
  if (!limit || !base) return '';
  const g = GOALS.find((x) => x.key === goal);
  const extras = [g && `goal: ${g.phrase}`, clean(audience) && `for ${clean(audience)}`, clean(tone) && `tone: ${clean(tone).toLowerCase()}`, clean(cta) && `call to action: ${clean(cta)}`, type === 'post' && clean(hookStyle) && `hook style: ${clean(hookStyle).toLowerCase()}`].filter(Boolean);
  const join = (b, list) => (list.length ? `${b} (${list.join('; ')})` : b);
  let list = extras.slice();
  while (list.length && join(base, list).length > limit.max) list.pop();
  let out = join(base, list);
  if (out.length > limit.max) out = base.slice(0, limit.max - 1).trimEnd() + '…';
  return out.slice(0, limit.max);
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
// (the video is made from it once edited), a carousel is made straight away. Only fields that endpoint already accepts are sent.
export const requestFor = (form) => {
  const topic = buildBrief(form);
  const pillarName = clean(form.pillarName) || undefined;
  if (form.type === 'post') return { engine: 'hooks', args: { topic, pillarName } };
  if (form.type === 'carousel') return { engine: 'carousels', args: { topic, pillarName, productName: clean(form.productName) || undefined, archetype: form.archetype || undefined } };
  if (form.type === 'video') return { engine: 'scripts', args: { topic, pillarName, scriptType: form.scriptType || 'reels' } };
  return null;
};

// Second step of a social post: captions written around the saved hook.
export const captionsRequest = (form, hookId) => ({ topic: buildBrief(form), pillarName: clean(form.pillarName) || undefined, hookId: hookId || undefined, platforms: form.platforms });
// A carousel's caption: no hook, same brief, one platform (the first chosen/connected one).
export const carouselCaptionRequest = (form, accounts) => ({ topic: buildBrief({ ...form, type: 'post' }), pillarName: clean(form.pillarName) || undefined, platforms: defaultPlatforms(accounts).slice(0, 1) });
// Video: the form fields for videos/generate once a script has been saved.
export const videoFields = (form, scriptId) => ({ scriptId: String(scriptId), includeVoiceover: String(!!form.voiceover), includeCaptions: 'true' });

// A generated caption, as saved to the caption library.
export const captionToSave = (c, { topic, pillarName }) => ({ platform: c.platform, text: c.text, hashtags: c.hashtags || [], topic, pillarName: pillarName || undefined });

// Where the person goes to see the finished thing.
export const resultLink = (type) => ({ post: { href: '/content/drafts', label: 'Open Drafts' }, carousel: { href: '/content/library?type=carousels', label: 'Open the carousel' }, video: { href: '/content/library?type=videos', label: 'Open the video' } }[type] || null);
