// Content DNA tags: the describable qualities of one published post - what KIND of hook, call to action, offer, visual, format and so on - so that results can be
// grouped and compared. Pure and deterministic: no database, no network, no model. A tag is a plain-language category, never a score, and a quality that cannot be
// read from the post is simply left out (an unknown is never guessed, so it can never become a "finding").
const { clean, hookShape } = require('../contentMemory/shape');

const text = (v) => clean(v == null ? '' : String(v), 600).toLowerCase();

// First match wins, in this order.
const hookAngle = (hook) => {
  const t = text(hook);
  if (!t) return null;
  const shape = hookShape(t);
  if (shape === 'list_promise') return 'list';
  if (shape === 'how_to') return 'how_to';
  if (/\b(myths?|truth about|the truth|actually|nobody tells|no one tells|secret|lie|lies)\b/.test(t)) return 'myth_busting';
  if (/\b(struggl\w*|tired of|sick of|frustrat\w*|problem|mistakes?|wrong|fail\w*|breaks?|broke|ruin\w*|wast\w*|hate|worst|stop|never|don't|can't|cannot|pain|hurts?|aches?|stuck|too (?:heavy|small|slow|tight|bulky)|killing|digging)\b/.test(t)) return 'problem_led';
  if (/\b(rated|loved by|trusted by|bestsellers?|best-sellers?|reviews?|customers say|\d[\d,]*\+?\s+(?:customers|people|travell?ers|users|stars|reviews))\b/.test(t)) return 'social_proof';
  if (shape === 'story') return 'story';
  if (shape === 'statistic') return 'statistic';
  if (shape === 'question' || /\b(what if|ever wondered|guess what|imagine)\b/.test(t)) return 'curiosity';
  if (/\b(get|enjoy|make|save|better|easier|faster|lighter|stronger|perfect|finally|upgrade|meet|introducing|discover)\b/.test(t)) return 'benefit_led';
  return 'statement';
};

const ctaCategory = (cta) => {
  const t = text(cta);
  if (!t) return null;
  if (/\b(save|share|tag|send (?:this )?to|bookmark)\b/.test(t)) return 'save_share';
  if (/\b(comment|tell us|let us know|reply|dm|drop us|ask us|what do you think)\b/.test(t)) return 'comment';
  if (/\b(sign ?up|subscribe|join|follow|newsletter|register)\b/.test(t)) return 'signup';
  if (/\b(shop|buy|order|get yours|grab|add to cart|pre-?order|claim)\b/.test(t)) return 'shop';
  if (/\b(learn|read|discover|find out|see how|explore|watch)\b/.test(t)) return 'learn';
  if (/\b(visit|link in bio|click|tap|book|call|contact|swipe)\b/.test(t)) return 'visit';
  return 'other';
};

const offerType = (...parts) => {
  const t = text(parts.filter(Boolean).join(' '));
  if (!t) return null;
  if (/\b(\d{1,2}\s?%\s*off|discounts?|on sale|sale\b|save \$?\d+|promo|coupon|use code|code\b)/.test(t)) return 'discount';
  if (/\bfree (?:shipping|delivery)\b/.test(t)) return 'free_shipping';
  if (/\b(free gift|freebie|giveaway|free with)\b/.test(t)) return 'free_gift';
  if (/\b(limited|last chance|ends (?:today|tonight|soon|sunday|friday)|today only|only \d+ left|hurry|while (?:stocks|supplies) last)\b/.test(t)) return 'limited_time';
  if (/\b(bundles?|2 for|buy one|bogo|set of)\b/.test(t)) return 'bundle';
  return 'none';
};

const captionLength = (caption) => {
  const t = clean(String(caption == null ? '' : caption).replace(/#\S+/g, ' '), 4000).trim();
  if (!t) return null;
  if (t.length <= 90) return 'short';
  if (t.length <= 280) return 'medium';
  return 'long';
};

const visualFraming = (...parts) => {
  const t = text(parts.filter(Boolean).join(' '));
  if (!t) return null;
  if (/\b(close-?up|macro|detail shot|texture|zoomed|extreme close)\b/.test(t)) return 'close_up';
  if (/\b(flat ?lay|top-?down|overhead|bird'?s[- ]eye)\b/.test(t)) return 'flat_lay';
  if (/\b(person|people|model|hands?|holding|wearing|carrying|woman|man|traveller|traveler|customer|walking)\b/.test(t)) return 'person_in_use';
  if (/\b(lifestyle|in use|outdoors?|street|travel|cafe|café|scene|environment|in context|on location|landscape)\b/.test(t)) return 'lifestyle_scene';
  if (/\b(studio|white background|clean background|plain background|seamless|packshot|pack shot|isolated)\b/.test(t)) return 'studio_clean';
  return null;
};

// Total frames of a carousel (cover included) -> a band. A post that is not a carousel has none.
const slideBand = (frames) => {
  const n = Number(frames);
  if (!Number.isFinite(n) || n < 2) return null;
  if (n <= 4) return '2-4';
  if (n <= 7) return '5-7';
  return '8+';
};

const funnelStage = (objective) => {
  const t = text(objective);
  if (!t) return null;
  if (/\b(conver\w*|sales?|purchase|buy|leads?|sign|revenue|promo\w*)\b/.test(t)) return 'conversion';
  if (/\b(consider\w*|traffic|evaluat\w*|compar\w*|learn|click|visit)\b/.test(t)) return 'consideration';
  if (/\b(awareness|reach|brand|engag\w*|educat\w*|trust|community|inspir\w*)\b/.test(t)) return 'awareness';
  return null;
};

const formatKind = ({ format, mediaType, mediaCount }) => {
  const t = text(format);
  if (/carousel/.test(t) || Number(mediaCount) > 1) return 'carousel';
  if (/reel|video|short|tiktok/.test(t) || mediaType === 'video') return 'video';
  if (mediaType === 'image' || /image|post|photo|static/.test(t)) return 'image';
  if (!mediaCount && !mediaType) return 'text';
  return null;
};

const small = (v, max = 60) => { const t = clean(v == null ? '' : String(v), max).toLowerCase(); return t || null; };

// Everything that can be read about a post. `lineage` is what lineage.resolve found; `colorFamily` comes from the picture (image.js) when it could be read.
const tagPost = ({ post, lineage = {}, colorFamily = null, text: given = {} }) => {
  const entry = lineage.entry || null;
  const hook = (lineage.hook && lineage.hook.text) || (entry && entry.hook) || given.hook || null;
  const brief = lineage.brief || null;
  const scene = brief && brief.visualDirection ? [brief.visualDirection.scene, brief.visualDirection.composition, brief.visualDirection.shot, brief.concept].filter(Boolean).join(' ') : (entry && entry.contentConcept) || '';
  const carouselFrames = lineage.carousel ? 1 + ((lineage.carousel.slides || []).length) : (Array.isArray(post.mediaUrls) && post.mediaUrls.length > 1 ? post.mediaUrls.length : null);
  const attrs = {
    hookAngle: hookAngle(hook),
    ctaCategory: ctaCategory((entry && entry.cta) || (lineage.carousel && lineage.carousel.cta) || given.cta),
    offerType: offerType(post.caption, hook, entry && entry.cta),
    captionLength: captionLength(post.caption),
    visualFraming: visualFraming(scene, lineage.creative && lineage.creative.prompt),
    slideBand: slideBand(carouselFrames),
    funnelStage: funnelStage(entry && entry.objective),
    layout: small(lineage.carousel && lineage.carousel.archetype, 30),
    format: formatKind({ format: entry && entry.format, mediaType: post.mediaType, mediaCount: Array.isArray(post.mediaUrls) ? post.mediaUrls.length : 0 }),
    colorFamily: colorFamily || null,
    product: small(lineage.productName || (lineage.creative && lineage.creative.productName), 60),
    audience: small(lineage.opportunity && lineage.opportunity.audience, 80),
    pillar: small(entry && entry.pillarName, 60),
  };
  return Object.fromEntries(Object.entries(attrs).filter(([, v]) => v));
};

// How each quality is written in a sentence, and how its values read.
const DIMENSIONS = {
  hookAngle: { label: 'hook style', phrase: (v) => `${HUMAN[v] || v} hooks` },
  ctaCategory: { label: 'call to action', phrase: (v) => `"${HUMAN[v] || v}" calls to action` },
  offerType: { label: 'offer', phrase: (v) => (v === 'none' ? 'posts with no offer' : `${HUMAN[v] || v} offers`) },
  captionLength: { label: 'caption length', phrase: (v) => `${v} captions` },
  visualFraming: { label: 'visual framing', phrase: (v) => `${HUMAN[v] || v} imagery` },
  slideBand: { label: 'carousel length', phrase: (v) => `${v}-slide carousels` },
  funnelStage: { label: 'funnel stage', phrase: (v) => `${v}-stage content` },
  layout: { label: 'carousel style', phrase: (v) => `${v.replace(/_/g, ' ')} carousels` },
  format: { label: 'format', phrase: (v) => `${v} posts` },
  colorFamily: { label: 'colour palette', phrase: (v) => `${HUMAN[v] || v} visuals` },
  product: { label: 'product', phrase: (v) => `posts featuring ${v}` },
  audience: { label: 'audience', phrase: (v) => `content aimed at ${v}` },
  pillar: { label: 'content pillar', phrase: (v) => `the "${v}" pillar` },
  // what the picture ACTUALLY shows (read by a vision model, vision.js) - as opposed to what the brief planned above
  productPresence: { label: 'product in picture', seen: true, phrase: (v) => `${HUMAN[v] || v} imagery` },
  peoplePresence: { label: 'people in picture', seen: true, phrase: (v) => (v === 'no_people' ? 'pictures with no people' : 'pictures with people in them') },
  setting: { label: 'setting shown', seen: true, phrase: (v) => `pictures set in ${HUMAN[v] || v} environments` },
  visualStyle: { label: 'visual style', seen: true, phrase: (v) => `${HUMAN[v] || v.replace(/_/g, ' ')} visual style` },
  textDensity: { label: 'text in picture', seen: true, phrase: (v) => (v === 'none' ? 'pictures with no text on them' : `pictures with ${v} amounts of text on them`) },
  composition: { label: 'composition', seen: true, phrase: (v) => `${HUMAN[v] || v.replace(/_/g, ' ')} compositions` },
  cameraAngle: { label: 'camera angle', seen: true, phrase: (v) => `${HUMAN[v] || v.replace(/_/g, ' ')} shots` },
  shotDistance: { label: 'shot distance', seen: true, phrase: (v) => `${HUMAN[v] || v.replace(/_/g, ' ')} shots` },
  backgroundTone: { label: 'background tone', seen: true, phrase: (v) => `${v} backgrounds` },
  dominantColor: { label: 'dominant colour', seen: true, phrase: (v) => `${v}-dominant pictures` },
};
const HUMAN = {
  problem_led: 'problem-led', benefit_led: 'benefit-led', myth_busting: 'myth-busting', how_to: 'how-to', social_proof: 'social-proof', list: 'list', curiosity: 'curiosity', story: 'story', statistic: 'statistic', statement: 'plain-statement',
  save_share: 'save / share', shop: 'shop', learn: 'learn', comment: 'comment', signup: 'sign-up', visit: 'visit',
  discount: 'discount', free_shipping: 'free-shipping', free_gift: 'free-gift', limited_time: 'limited-time', bundle: 'bundle',
  close_up: 'close-up', flat_lay: 'flat-lay', person_in_use: 'person-in-use', lifestyle_scene: 'lifestyle-scene', studio_clean: 'clean-studio',
  product_dominant: 'product-dominant', product_supporting: 'product-supporting', product_small: 'small-product', product_shown: 'product-showing', no_product: 'product-free',
  home_interior: 'home-interior', office_work: 'office / work', outdoor_nature: 'outdoor / nature', urban_street: 'urban street', travel_transit: 'travel / airport', retail_store: 'retail-store', food_venue: 'food-venue', gym_sport: 'gym / sport', abstract_graphic: 'abstract / graphic', studio: 'studio',
  premium_editorial: 'premium editorial', minimal_clean: 'minimal clean', lifestyle_candid: 'lifestyle candid', bold_graphic: 'bold graphic', ugc_authentic: 'authentic / UGC-style', illustration: 'illustrated', text_led: 'text-led',
  subject_centered: 'centered-subject', subject_left: 'subject-left', subject_right: 'subject-right', full_frame: 'full-frame', split_or_collage: 'split / collage', text_dominant: 'text-dominant',
  eye_level: 'eye-level', high_angle: 'high-angle', low_angle: 'low-angle', top_down: 'top-down', medium: 'medium', wide: 'wide-angle',
  warm_tones: 'warm-toned', green_tones: 'green-toned', blue_tones: 'blue-toned', pink_purple_tones: 'pink / purple-toned', light_neutral: 'light neutral', dark: 'dark', muted_neutral: 'muted neutral',
};

module.exports = { hookAngle, ctaCategory, offerType, captionLength, visualFraming, slideBand, funnelStage, formatKind, tagPost, DIMENSIONS, HUMAN };
